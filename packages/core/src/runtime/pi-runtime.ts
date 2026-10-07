/**
 * The agent loop, done by pi (@earendil-works/pi-agent-core), streamed as AG-UI.
 *
 * The only file in O that knows pi's agent. For one turn it:
 *
 *   1. finds the model, through the user's own connected providers
 *   2. turns our chat into pi messages (system prompt first)
 *   3. runs pi's agent loop with them
 *   4. translates pi's events into AG-UI's as they arrive
 *
 * pi numbers the blocks of a reply (`contentIndex`: thinking, text, thinking…).
 * AG-UI gives each block its own message with its own id instead. So when pi
 * starts a block, we give it a new id and remember it by its index:
 *
 *   pi text_start      (index 1) → TEXT_MESSAGE_START      { messageId: a1, role: "assistant" }
 *   pi text_delta      (index 1) → TEXT_MESSAGE_CONTENT    { messageId: a1, delta }
 *   pi text_end        (index 1) → TEXT_MESSAGE_END        { messageId: a1 } + message.completed
 *   pi thinking_start  (index 0) → REASONING_MESSAGE_START { messageId: r1, role: "reasoning" }
 *   pi thinking_delta  (index 0) → REASONING_MESSAGE_CONTENT …
 *   pi thinking_end    (index 0) → REASONING_MESSAGE_END   + message.completed
 *   loop ends                    → finished
 *
 * We use pi's low-level `agentLoopContinue`, not its `Agent` class: the chat
 * history lives in our database, so each turn we hand pi the whole
 * conversation and pi keeps nothing between turns.
 *
 * Uses:    runtime/agent-runtime.ts, models/service.ts (forUser), pi-agent-core, pi-ai, @ag-ui/core
 * Used by: index.ts (created once), chat/runner.ts (through AgentRuntime)
 * Built:   3.1
 */
import { EventType } from "@ag-ui/core"
import type { StopReason, UserMessage } from "@app/protocol"
import { type AgentLoopConfig, agentLoopContinue } from "@earendil-works/pi-agent-core"
import type {
  Api,
  AssistantMessageEvent,
  Model,
  AssistantMessage as PiAssistantMessage,
  Message as PiMessage,
  TextContent,
  Usage,
} from "@earendil-works/pi-ai"
import { v7 as uuidv7 } from "uuid"
import type { ModelsService } from "../models/service.ts"
import type { AgentRuntime, RunInput, RuntimeEvent } from "./agent-runtime.ts"

/** All PiRuntime needs from ModelsService. Tests hand in pi's fake models instead. */
export type ModelsForUser = Pick<ModelsService, "forUser">

/** How hard a model that can think thinks. */
const DEFAULT_REASONING = "medium"

/** A block of the reply that pi has started and not yet ended. */
interface OpenBlock {
  messageId: string
  kind: "text" | "thinking"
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

    // 2 + 3. Our chat as pi messages, into pi's loop.
    const context = { messages: toPiMessages(input, model) }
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

    case "text_end":
    case "thinking_end": {
      const block = openBlocks.get(update.contentIndex)
      if (!block) {
        return []
      }
      openBlocks.delete(update.contentIndex)
      return closeBlock(block, update.content)
    }

    // Tool calls arrive in Phase 4.
    default:
      return []
  }
}

/** The END event for a block, plus the finished message (unless nothing was written). */
function closeBlock(block: OpenBlock, content: string): RuntimeEvent[] {
  const events: RuntimeEvent[] = []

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
 * AG-UI splits one reply into several messages (thinking, text, text…); pi
 * wants one assistant message per reply. So the text messages of a reply are
 * joined back into one, and its thinking is left out: it was for that turn,
 * and providers don't need it again.
 */
function toPiMessages(input: RunInput, model: Model<Api>): PiMessage[] {
  const messages: PiMessage[] = []

  if (input.systemPrompt.trim() !== "") {
    messages.push({ role: "system", content: input.systemPrompt, timestamp: Date.now() })
  }

  for (const message of input.history) {
    if (message.role === "user") {
      messages.push({ role: "user", content: textOf(message), timestamp: Date.now() })
      continue
    }

    if (message.role === "reasoning") {
      continue
    }

    const text: TextContent = { type: "text", text: message.content ?? "" }
    const previous = messages.at(-1)
    if (previous?.role === "assistant") {
      previous.content.push(text)
      continue
    }

    messages.push({
      role: "assistant",
      content: [text],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: NO_USAGE,
      stopReason: "stop",
      timestamp: Date.now(),
    })
  }

  return messages
}

/** A user message's text. AG-UI allows a list of parts (text, images…); we send text. */
function textOf(message: UserMessage): string {
  if (typeof message.content === "string") {
    return message.content
  }

  let text = ""
  for (const part of message.content) {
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
