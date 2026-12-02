/**
 * The agent loop, done by pi (@earendil-works/pi-agent-core), streamed as AG-UI.
 *
 * The only file in O that knows pi's agent. For one turn it:
 *
 *   1. finds the model, through the user's own connected providers
 *   2. turns our chat into pi messages (system prompt first), and our tools
 *      into pi tools
 *   3. runs pi's agent loop with them: the model answers, calls tools, pi
 *      runs them and hands the results back, until the model is done
 *   4. translates pi's events into AG-UI's as they arrive
 *
 * pi numbers the blocks of a reply (`contentIndex`: thinking, text, a tool
 * call…). AG-UI gives each block its own message with its own id instead.
 * So when pi starts a block, we give it a new id and remember it by its index:
 *
 *   pi text_start      (index 1) → TEXT_MESSAGE_START      { messageId: a1, role: "assistant" }
 *   pi text_delta      (index 1) → TEXT_MESSAGE_CONTENT    { messageId: a1, delta }
 *   pi text_end        (index 1) → TEXT_MESSAGE_END        { messageId: a1 } + message.completed
 *   pi thinking_start  (index 0) → REASONING_MESSAGE_START { messageId: r1, role: "reasoning" }
 *   pi thinking_delta  (index 0) → REASONING_MESSAGE_CONTENT …
 *   pi thinking_end    (index 0) → REASONING_MESSAGE_END   + message.completed
 *   pi toolcall_start  (index 2) → TOOL_CALL_START         { toolCallId: t1, parentMessageId: a2 }
 *   pi toolcall_delta  (index 2) → TOOL_CALL_ARGS          { toolCallId: t1, delta }  + the call's words, live
 *   pi toolcall_end    (index 2) → TOOL_CALL_END           + message.completed (a2, with toolCalls and words)
 *   the tool shows progress      → CUSTOM tool.output       { toolCallId: t1, output: "10\n9" }
 *   the tool shows something     → CUSTOM tool.shown        { toolCallId: t1, shown: { touches: […] } }
 *   pi runs the tool             → message.completed       { role: "tool", toolCallId: t1, content }
 *   you steered                  → CUSTOM steer.cut for what was still being written,
 *                                  message.completed { role: "user" } once it's in
 *   loop ends                    → finished
 *
 * We use pi's low-level `agentLoopContinue`, not its `Agent` class: the chat
 * history lives in our database, so each turn we hand pi the whole
 * conversation and pi keeps nothing between turns.
 *
 * How a tool call streams, words included, is in pi-tool-calls.ts. Around every
 * model request sit withRetries (a busy provider is asked again) and, when you
 * can steer the turn, cutForSteers.
 *
 * Uses:    runtime/agent-runtime.ts, runtime/pi-tools.ts, runtime/pi-tool-calls.ts, runtime/retry.ts, runtime/steer-cut.ts, models/service.ts (forUser),
 *          pi-agent-core, pi-ai, @ag-ui/core
 * Used by: index.ts (created once), chat/runner.ts (through AgentRuntime)
 * Built:   3.1 · tools 4.1 · a call's words, live tool output 4.2 · retries, steering 3.7
 */
import { EventType } from "@ag-ui/core"
import { STEER_CUT_EVENT, type StopReason, type ToolMessage, type UserMessage } from "@app/protocol"
import {
  type AgentLoopConfig,
  type AgentMessage,
  type AgentTool,
  agentLoopContinue,
} from "@earendil-works/pi-agent-core"
import type {
  Api,
  AssistantMessageEvent,
  ImageContent,
  Model,
  AssistantMessage as PiAssistantMessage,
  Message as PiMessage,
  TextContent,
  ToolCall,
  Usage,
} from "@earendil-works/pi-ai"
import { v7 as uuidv7 } from "uuid"
import type { ModelsService } from "../models/service.ts"
import type { AgentRuntime, RunInput, RuntimeEvent } from "./agent-runtime.ts"
import { continueToolCall, finishToolCall, startToolCall, type ToolsByName } from "./pi-tool-calls.ts"
import { type ToolDetails, toPiTool } from "./pi-tools.ts"
import { withRetries } from "./retry.ts"
import { type CutReplies, cutForSteers } from "./steer-cut.ts"

/** All PiRuntime needs from ModelsService. Tests hand in pi's fake models instead. */
export type ModelsForUser = Pick<ModelsService, "forUser">

/** How hard a model that can think thinks. */
const DEFAULT_REASONING = "medium"

/** What the model is told when history holds a tool call that never got its result (Stop, a crash). */
const UNFINISHED_TOOL_CALL = "This tool call was stopped before it finished."

/** A block of the reply that pi has started and not yet ended. */
export interface OpenBlock {
  /** The AG-UI message the block becomes. For a tool call, the assistant message that holds it. */
  messageId: string
  kind: "text" | "thinking" | "toolCall"
  /** Tool calls only: TOOL_CALL_START has gone out, under this id. */
  toolCallId?: string
  /** Tool calls only: which tool. */
  toolName?: string
  /** Tool calls only: the arguments' JSON text so far. */
  argumentsSoFar?: string
  /** Tool calls only: the words last sent to the app. */
  activity?: string
}

export class PiRuntime implements AgentRuntime {
  private models: ModelsForUser

  constructor(models: ModelsForUser) {
    this.models = models
  }

  async *run(input: RunInput, signal: AbortSignal): AsyncIterable<RuntimeEvent> {
    // 1. The model, with the user's own credentials.
    const models = this.models.forUser(input.userId)
    const model = models.getModel(input.provider, input.model)
    if (!model) {
      throw new Error(`${input.model} isn't available any more. Pick another model in the agent's settings.`)
    }

    // 2 + 3. Our chat and tools as pi's, into pi's loop.
    const tools: AgentTool[] = []
    const toolsByName: ToolsByName = new Map()
    for (const tool of input.tools) {
      tools.push(toPiTool(tool, input.toolContext))
      toolsByName.set(tool.name, tool)
    }
    const context = { messages: toPiMessages(input, model), tools }
    /** Replies cut short because you steered. */
    const cut: CutReplies = new WeakSet()
    /** The messages you steered with, by the pi message each became. */
    const steered = new Map<AgentMessage, UserMessage>()
    const config: AgentLoopConfig = {
      model,
      // Our messages are already plain model messages. Only a reply cut short
      // before it said anything is left out: providers refuse an empty one.
      convertToLlm: (messages) => (messages as PiMessage[]).filter((message) => !saidNothing(message, cut)),
    }
    // What you say meanwhile: pi asks after each step, and once more before it would stop.
    const steering = input.steering
    if (steering !== undefined) {
      const takeSteers = async (): Promise<AgentMessage[]> => {
        const taken: AgentMessage[] = []
        for (const message of await steering.take()) {
          const piMessage = toPiUserMessage(message)
          steered.set(piMessage, message)
          taken.push(piMessage)
        }
        return taken
      }
      config.getSteeringMessages = takeSteers
      config.getFollowUpMessages = takeSteers
    }
    // pi doesn't ask the model to think unless told to. Models that can think
    // do, at a medium effort, until agents get their own effort setting.
    if (model.reasoning) {
      config.reasoning = input.thinking ?? DEFAULT_REASONING
    }
    let streamFn = withRetries(models.streamSimple.bind(models))
    if (steering !== undefined) {
      streamFn = cutForSteers(streamFn, steering, cut)
    }
    const piEvents = agentLoopContinue(context, config, signal, streamFn)

    // 4. Translate, keeping track of the blocks pi has open, by contentIndex.
    const openBlocks = new Map<number, OpenBlock>()
    let stopReason: StopReason = "end_turn"

    for await (const event of piEvents) {
      if (event.type === "message_update") {
        const translated = translateUpdate(event.assistantMessageEvent, openBlocks, toolsByName)
        for (const ourEvent of translated) {
          yield ourEvent
        }
        continue
      }

      // A tool showed what it has so far, while it runs.
      if (event.type === "tool_execution_update") {
        const shown = shownOf(event.partialResult)
        if (shown !== undefined) {
          yield {
            type: EventType.CUSTOM,
            name: "tool.shown",
            value: { toolCallId: event.toolCallId, shown },
          }
          continue
        }
        yield {
          type: EventType.CUSTOM,
          name: "tool.output",
          value: { toolCallId: event.toolCallId, output: resultTextOf(event.partialResult) },
        }
        continue
      }

      // pi ran a tool: its result is a message of its own. One that came
      // back after Stop was stopped, not failed.
      if (event.type === "tool_execution_end") {
        yield {
          type: "message.completed",
          message: toolResultMessage(event.toolCallId, event.result, event.isError, signal.aborted),
        }
        continue
      }

      // A message you steered with is in: saved here, where the model reads it.
      if (event.type === "message_end" && event.message.role === "user") {
        const message = steered.get(event.message)
        if (message !== undefined) {
          yield { type: "message.completed", message }
        }
        continue
      }

      if (event.type === "message_end" && event.message.role === "assistant") {
        const reply = event.message

        // Cut short because you steered: take away what was still being written.
        if (cut.has(reply)) {
          const ids: string[] = []
          for (const block of openBlocks.values()) {
            ids.push(block.toolCallId ?? block.messageId)
          }
          openBlocks.clear()
          if (ids.length > 0) {
            yield { type: EventType.CUSTOM, name: STEER_CUT_EVENT, value: { ids } }
          }
          continue
        }

        // Stop, or an error, can cut a block off before pi ends it. Close those with what was written.
        for (const [index, block] of openBlocks) {
          const written = writtenSoFar(reply, index)
          for (const ourEvent of closeBlock(block, written)) {
            yield ourEvent
          }
        }
        openBlocks.clear()

        if (reply.stopReason === "error") {
          throw new Error(reply.errorMessage ?? "The model returned an error")
        }
        stopReason = toStopReason(reply)
      }
    }

    yield { type: "finished", stopReason }
  }
}

/** One pi stream event → the AG-UI events it means (often one, sometimes none). */
function translateUpdate(
  update: AssistantMessageEvent,
  openBlocks: Map<number, OpenBlock>,
  tools: ToolsByName,
): RuntimeEvent[] {
  switch (update.type) {
    case "text_start": {
      const block: OpenBlock = { messageId: uuidv7(), kind: "text" }
      openBlocks.set(update.contentIndex, block)
      return [{ type: EventType.TEXT_MESSAGE_START, messageId: block.messageId, role: "assistant" }]
    }

    case "thinking_start": {
      const block: OpenBlock = { messageId: uuidv7(), kind: "thinking" }
      openBlocks.set(update.contentIndex, block)
      return [{ type: EventType.REASONING_MESSAGE_START, messageId: block.messageId, role: "reasoning" }]
    }

    case "toolcall_start": {
      const block: OpenBlock = { messageId: uuidv7(), kind: "toolCall" }
      openBlocks.set(update.contentIndex, block)
      return startToolCall(update, block, tools)
    }

    case "text_delta": {
      const block = openBlocks.get(update.contentIndex)
      // AG-UI deltas are never empty.
      if (!block || update.delta === "") {
        return []
      }
      return [{ type: EventType.TEXT_MESSAGE_CONTENT, messageId: block.messageId, delta: update.delta }]
    }

    case "thinking_delta": {
      const block = openBlocks.get(update.contentIndex)
      if (!block || update.delta === "") {
        return []
      }
      return [{ type: EventType.REASONING_MESSAGE_CONTENT, messageId: block.messageId, delta: update.delta }]
    }

    case "toolcall_delta": {
      const block = openBlocks.get(update.contentIndex)
      if (!block) {
        return []
      }
      return continueToolCall(update, block, tools)
    }

    case "text_end":
    case "thinking_end": {
      const block = openBlocks.get(update.contentIndex)
      if (!block) {
        return []
      }
      openBlocks.delete(update.contentIndex)
      return closeBlock(block, update.content)
    }

    case "toolcall_end": {
      const block = openBlocks.get(update.contentIndex)
      if (!block) {
        return []
      }
      openBlocks.delete(update.contentIndex)
      return finishToolCall(block, update.toolCall, tools)
    }

    default:
      return []
  }
}

/**
 * The END event for a text or thinking block, plus the finished message
 * (unless nothing was written). A tool call cut off by Stop only gets its
 * END: half its arguments aren't a call, so nothing is saved and pi never
 * runs it.
 */
function closeBlock(block: OpenBlock, content: string): RuntimeEvent[] {
  const events: RuntimeEvent[] = []

  if (block.kind === "toolCall") {
    if (block.toolCallId !== undefined) {
      events.push({ type: EventType.TOOL_CALL_END, toolCallId: block.toolCallId })
    }
    return events
  }

  if (block.kind === "text") {
    events.push({ type: EventType.TEXT_MESSAGE_END, messageId: block.messageId })
    if (content !== "") {
      events.push({ type: "message.completed", message: { id: block.messageId, role: "assistant", content } })
    }
    return events
  }

  events.push({ type: EventType.REASONING_MESSAGE_END, messageId: block.messageId })
  if (content !== "") {
    events.push({ type: "message.completed", message: { id: block.messageId, role: "reasoning", content } })
  }
  return events
}

/** What a tool returned, as an AG-UI tool message. An error keeps its text as `error` too; a stopped call says it was stopped instead. */
function toolResultMessage(
  toolCallId: string,
  result: { content?: (TextContent | ImageContent)[]; details?: unknown },
  isError: boolean,
  stopped: boolean,
): ToolMessage {
  const text = resultTextOf(result)
  const message: ToolMessage = { id: uuidv7(), role: "tool", toolCallId, content: text }
  const shown = shownOf(result)
  if (shown !== undefined) {
    message.metadata = { shown }
  }
  if (stopped) {
    message.metadata = { ...message.metadata, stopped: true }
    return message
  }
  if (isError) {
    message.error = text
  }
  return message
}

/** What a tool shows the person besides its text (pi-tools.ts puts it in pi's details). */
function shownOf(result: { details?: unknown }): unknown {
  const details = result.details as ToolDetails | undefined
  return details?.shown
}

/** A tool result's text: its text parts, joined. */
function resultTextOf(result: { content?: (TextContent | ImageContent)[] }): string {
  let text = ""
  for (const part of result.content ?? []) {
    if (part.type === "text") {
      text += part.text
    }
  }
  return text
}

function toPiUserMessage(message: UserMessage): PiMessage {
  return { role: "user", content: textOf(message.content), timestamp: Date.now() }
}

/** A reply cut short with nothing in it but thinking, or nothing at all. */
function saidNothing(message: PiMessage, cut: CutReplies): boolean {
  if (message.role !== "assistant" || !cut.has(message)) {
    return false
  }
  return message.content.every((block) => block.type === "thinking")
}

/** The text of block `index` in pi's (possibly cut-off) reply. */
function writtenSoFar(reply: PiAssistantMessage, index: number): string {
  const block = reply.content[index]
  if (block?.type === "text") {
    return block.text
  }
  if (block?.type === "thinking") {
    return block.thinking
  }
  return ""
}

/**
 * Our chat as pi messages: the system prompt first (if there is one), then
 * the conversation.
 *
 * AG-UI splits one reply into several messages (thinking, text, tool calls…);
 * pi wants one assistant message per model reply. So the text and tool calls
 * of a reply are joined back into one, and its thinking is left out: it was
 * for that turn, and providers don't need it again. A tool's result becomes
 * pi's toolResult message, which also ends the reply it answers.
 */
function toPiMessages(input: RunInput, model: Model<Api>): PiMessage[] {
  const messages: PiMessage[] = []

  if (input.systemPrompt.trim() !== "") {
    messages.push({ role: "system", content: input.systemPrompt, timestamp: Date.now() })
  }

  // Tool results need the name of the tool they answer.
  const toolNames = new Map<string, string>()

  for (const message of input.history) {
    if (message.role === "user") {
      messages.push(toPiUserMessage(message))
      continue
    }

    if (message.role === "reasoning") {
      continue
    }

    if (message.role === "tool") {
      messages.push({
        role: "toolResult",
        toolCallId: message.toolCallId,
        toolName: toolNames.get(message.toolCallId) ?? "",
        content: [{ type: "text", text: textOf(message.content) }],
        isError: message.error !== undefined,
        timestamp: Date.now(),
      })
      continue
    }

    const blocks: (TextContent | ToolCall)[] = []
    if (message.content) {
      blocks.push({ type: "text", text: message.content })
    }
    for (const toolCall of message.toolCalls ?? []) {
      toolNames.set(toolCall.id, toolCall.function.name)
      blocks.push({
        type: "toolCall",
        id: toolCall.id,
        name: toolCall.function.name,
        arguments: parseArguments(toolCall.function.arguments),
      })
    }

    const previous = messages.at(-1)
    if (previous?.role === "assistant") {
      previous.content.push(...blocks)
      continue
    }

    messages.push({
      role: "assistant",
      content: blocks,
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: NO_USAGE,
      stopReason: "stop",
      timestamp: Date.now(),
    })
  }

  return answerUnfinishedToolCalls(messages)
}

/**
 * Every tool call needs a result before the conversation goes on, or
 * providers refuse it. A call Stop (or a crash) cut off before it ran has
 * none, so it gets one saying so, right after the reply that made it.
 */
function answerUnfinishedToolCalls(messages: PiMessage[]): PiMessage[] {
  const answered = new Set<string>()
  for (const message of messages) {
    if (message.role === "toolResult") {
      answered.add(message.toolCallId)
    }
  }

  const complete: PiMessage[] = []
  for (const message of messages) {
    complete.push(message)
    if (message.role !== "assistant") {
      continue
    }
    for (const block of message.content) {
      if (block.type === "toolCall" && !answered.has(block.id)) {
        complete.push({
          role: "toolResult",
          toolCallId: block.id,
          toolName: block.name,
          content: [{ type: "text", text: UNFINISHED_TOOL_CALL }],
          isError: true,
          timestamp: Date.now(),
        })
      }
    }
  }
  return complete
}

/** A tool call's saved arguments (JSON text) back into an object. Broken JSON becomes {}. */
function parseArguments(argumentsJson: string): ToolCall["arguments"] {
  try {
    const parsed: unknown = JSON.parse(argumentsJson)
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as ToolCall["arguments"]
    }
  } catch {
    // Saved by us from valid JSON, so this shouldn't happen; an empty call is the safe answer.
  }
  return {}
}

/** A message's text. AG-UI allows a list of parts (text, images…); we send text. */
function textOf(content: UserMessage["content"]): string {
  if (typeof content === "string") {
    return content
  }

  let text = ""
  for (const part of content) {
    if (part.type === "text") {
      text += part.text
    }
  }
  return text
}

function toStopReason(reply: PiAssistantMessage): StopReason {
  if (reply.stopReason === "aborted") {
    return "cancelled"
  }
  if (reply.stopReason === "length") {
    return "max_tokens"
  }
  return "end_turn"
}

/** pi wants token counts on every assistant message; for replayed history we don't have them. */
const NO_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}
