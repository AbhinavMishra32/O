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
 *   pi toolcall_delta  (index 2) → TOOL_CALL_ARGS          { toolCallId: t1, delta }
 *   pi toolcall_end    (index 2) → TOOL_CALL_END           + message.completed (a2, with toolCalls)
 *   pi runs the tool             → message.completed       { role: "tool", toolCallId: t1, content }
 *   loop ends                    → finished
 *
 * We use pi's low-level `agentLoopContinue`, not its `Agent` class: the chat
 * history lives in our database, so each turn we hand pi the whole
 * conversation and pi keeps nothing between turns.
 *
 * Uses:    runtime/agent-runtime.ts, runtime/pi-tools.ts, models/service.ts (forUser),
 *          pi-agent-core, pi-ai, @ag-ui/core
 * Used by: index.ts (created once), chat/runner.ts (through AgentRuntime)
 * Built:   3.1 · tools 4.1
 */
import { EventType } from "@ag-ui/core"
import type { StopReason, ToolMessage, UserMessage } from "@app/protocol"
import { type AgentLoopConfig, type AgentTool, agentLoopContinue } from "@earendil-works/pi-agent-core"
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
import { toPiTool } from "./pi-tools.ts"

/** All PiRuntime needs from ModelsService. Tests hand in pi's fake models instead. */
export type ModelsForUser = Pick<ModelsService, "forUser">

/** How hard a model that can think thinks. */
const DEFAULT_REASONING = "medium"

/** What the model is told when history holds a tool call that never got its result (Stop, a crash). */
const UNFINISHED_TOOL_CALL = "This tool call was stopped before it finished."

/** A block of the reply that pi has started and not yet ended. */
interface OpenBlock {
  /** The AG-UI message the block becomes. For a tool call, the assistant message that holds it. */
  messageId: string
  kind: "text" | "thinking" | "toolCall"
  /** Tool calls only: TOOL_CALL_START has gone out, under this id. */
  toolCallId?: string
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
      throw new Error(`The model ${input.provider}/${input.model} isn't available`)
    }

    // 2 + 3. Our chat and tools as pi's, into pi's loop.
    const tools: AgentTool[] = []
    for (const tool of input.tools) {
      tools.push(toPiTool(tool, input.toolContext))
    }
    const context = { messages: toPiMessages(input, model), tools }
    const config: AgentLoopConfig = {
      model,
      // Our messages are already plain model messages; nothing to filter.
      convertToLlm: (messages) => messages,
    }
    // pi doesn't ask the model to think unless told to. Models that can think
    // do, at a medium effort, until agents get their own effort setting.
    if (model.reasoning) {
      config.reasoning = DEFAULT_REASONING
    }
    const streamFn = models.streamSimple.bind(models)
    const piEvents = agentLoopContinue(context, config, signal, streamFn)

    // 4. Translate, keeping track of the blocks pi has open, by contentIndex.
    const openBlocks = new Map<number, OpenBlock>()
    let stopReason: StopReason = "end_turn"

    for await (const event of piEvents) {
      if (event.type === "message_update") {
        const translated = translateUpdate(event.assistantMessageEvent, openBlocks)
        for (const ourEvent of translated) {
          yield ourEvent
        }
        continue
      }

      // pi ran a tool: its result is a message of its own.
      if (event.type === "tool_execution_end") {
        yield {
          type: "message.completed",
          message: toolResultMessage(event.toolCallId, event.result, event.isError),
        }
        continue
      }

      if (event.type === "message_end" && event.message.role === "assistant") {
        const reply = event.message
        if (reply.stopReason === "error") {
          throw new Error(reply.errorMessage ?? "The model returned an error")
        }
        stopReason = toStopReason(reply)

        // Stop can cut a block off before pi ends it. Close those with what was written.
        for (const [index, block] of openBlocks) {
          const written = writtenSoFar(reply, index)
          for (const ourEvent of closeBlock(block, written)) {
            yield ourEvent
          }
        }
        openBlocks.clear()
      }
    }

    yield { type: "finished", stopReason }
  }
}

/** One pi stream event → the AG-UI events it means (often one, sometimes none). */
function translateUpdate(update: AssistantMessageEvent, openBlocks: Map<number, OpenBlock>): RuntimeEvent[] {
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
      // Most providers name the call right away. If this one doesn't, the
      // call goes out whole at toolcall_end instead of streaming.
      const toolCall = update.partial.content[update.contentIndex]
      if (toolCall?.type !== "toolCall" || toolCall.id === "" || toolCall.name === "") {
        return []
      }
      block.toolCallId = toolCall.id
      return [toolCallStart(toolCall, block)]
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
      if (!block || block.toolCallId === undefined || update.delta === "") {
        return []
      }
      return [{ type: EventType.TOOL_CALL_ARGS, toolCallId: block.toolCallId, delta: update.delta }]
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
      return finishToolCall(block, update.toolCall)
    }

    default:
      return []
  }
}

function toolCallStart(toolCall: ToolCall, block: OpenBlock): RuntimeEvent {
  return {
    type: EventType.TOOL_CALL_START,
    toolCallId: toolCall.id,
    toolCallName: toolCall.name,
    parentMessageId: block.messageId,
  }
}

/**
 * The model finished writing a tool call: end its live events, and hand it
 * over as an assistant message of its own. pi runs it next.
 */
function finishToolCall(block: OpenBlock, toolCall: ToolCall): RuntimeEvent[] {
  const events: RuntimeEvent[] = []
  const argumentsJson = JSON.stringify(toolCall.arguments)

  // It didn't stream (no id at the start): send it whole now.
  if (block.toolCallId === undefined) {
    events.push(toolCallStart(toolCall, block))
    events.push({ type: EventType.TOOL_CALL_ARGS, toolCallId: toolCall.id, delta: argumentsJson })
  }

  events.push({ type: EventType.TOOL_CALL_END, toolCallId: toolCall.id })
  events.push({
    type: "message.completed",
    message: {
      id: block.messageId,
      role: "assistant",
      toolCalls: [
        { id: toolCall.id, type: "function", function: { name: toolCall.name, arguments: argumentsJson } },
      ],
    },
  })
  return events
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

/** What a tool returned, as an AG-UI tool message. An error keeps its text as `error` too. */
function toolResultMessage(
  toolCallId: string,
  result: { content?: (TextContent | ImageContent)[] },
  isError: boolean,
): ToolMessage {
  let text = ""
  for (const part of result.content ?? []) {
    if (part.type === "text") {
      text += part.text
    }
  }

  const message: ToolMessage = { id: uuidv7(), role: "tool", toolCallId, content: text }
  if (isError) {
    message.error = text
  }
  return message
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
      messages.push({ role: "user", content: textOf(message.content), timestamp: Date.now() })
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
