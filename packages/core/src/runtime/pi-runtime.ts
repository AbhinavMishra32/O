/**
 * The agent loop, done by pi (@earendil-works/pi-agent-core).
 *
 * The only file in O that knows pi's agent. For one turn it:
 *
 *   1. finds the model, through the user's own connected providers
 *   2. turns our messages into pi's (system prompt first, then the chat)
 *   3. runs pi's agent loop with them
 *   4. translates pi's events into ours as they arrive:
 *
 *        pi message_start  (assistant)      → message.started
 *        pi message_update (text_delta)     → text.delta      (blockIndex = pi's contentIndex)
 *        pi message_update (thinking_delta) → thinking.delta  (blockIndex = pi's contentIndex)
 *        pi message_end    (assistant)      → message.completed
 *        loop ends                          → finished
 *
 * We use pi's low-level `agentLoopContinue`, not its `Agent` class: the chat
 * history lives in our database, so each turn we hand pi the whole
 * conversation and pi keeps nothing between turns.
 *
 * Uses:    runtime/agent-runtime.ts, models/service.ts (forUser), pi-agent-core, pi-ai
 * Used by: index.ts (created once), chat/runner.ts (through AgentRuntime)
 * Built:   3.1
 */
import type { AssistantMessage, Message, StopReason, TextBlock, ThinkingBlock } from "@app/protocol"
import { type AgentLoopConfig, agentLoopContinue } from "@earendil-works/pi-agent-core"
import type {
  Api,
  Model,
  AssistantMessage as PiAssistantMessage,
  Message as PiMessage,
  Usage,
} from "@earendil-works/pi-ai"
import { v7 as uuidv7 } from "uuid"
import type { ModelsService } from "../models/service.ts"
import type { AgentRuntime, RunInput, RuntimeEvent } from "./agent-runtime.ts"

/** All PiRuntime needs from ModelsService. Tests hand in pi's fake models instead. */
export type ModelsForUser = Pick<ModelsService, "forUser">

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
    const streamFn = models.streamSimple.bind(models)
    const piEvents = agentLoopContinue(context, config, signal, streamFn)

    // 4. Translate. pi has no id for a reply, so we give it one when it starts.
    let messageId = ""
    let stopReason: StopReason = "end_turn"

    for await (const event of piEvents) {
      switch (event.type) {
        case "message_start": {
          if (event.message.role === "assistant") {
            messageId = uuidv7()
            yield { type: "message.started", messageId }
          }
          break
        }

        case "message_update": {
          const update = event.assistantMessageEvent
          if (update.type === "text_delta") {
            yield { type: "text.delta", messageId, blockIndex: update.contentIndex, delta: update.delta }
          }
          if (update.type === "thinking_delta") {
            yield { type: "thinking.delta", messageId, blockIndex: update.contentIndex, delta: update.delta }
          }
          break
        }

        case "message_end": {
          if (event.message.role !== "assistant") {
            break
          }
          const reply = event.message
          if (reply.stopReason === "error") {
            throw new Error(reply.errorMessage ?? "The model returned an error")
          }
          stopReason = toStopReason(reply)

          const message = toOurMessage(messageId, reply)
          // Stop before the first word leaves nothing worth saving.
          if (message.content.length > 0) {
            yield { type: "message.completed", message }
          }
          break
        }
      }
    }

    yield { type: "finished", stopReason }
  }
}

/** The system prompt first (if there is one), then the chat. */
function toPiMessages(input: RunInput, model: Model<Api>): PiMessage[] {
  const messages: PiMessage[] = []

  if (input.systemPrompt.trim() !== "") {
    messages.push({ role: "system", content: input.systemPrompt, timestamp: Date.now() })
  }

  for (const message of input.history) {
    if (message.role === "user") {
      messages.push({ role: "user", content: message.content, timestamp: message.createdAt })
      continue
    }

    // Earlier replies go back as their text only. Their thinking was for that
    // turn; providers don't need it again (and can't check it without the
    // signatures we don't keep).
    const textBlocks: TextBlock[] = []
    for (const block of message.content) {
      if (block.type === "text") {
        textBlocks.push(block)
      }
    }
    messages.push({
      role: "assistant",
      content: textBlocks,
      api: model.api,
      provider: message.provider,
      model: message.model,
      usage: NO_USAGE,
      stopReason: "stop",
      timestamp: message.createdAt,
    })
  }

  return messages
}

/**
 * pi's finished reply as ours: text and thinking blocks, in pi's order, so a
 * delta's blockIndex points at the same block here. (pi's only other block
 * type is a tool call, which can't happen before tools arrive in Phase 4;
 * then it gets its own block type and the indexes still line up.)
 */
function toOurMessage(id: string, reply: PiAssistantMessage): AssistantMessage {
  const content: (TextBlock | ThinkingBlock)[] = []
  for (const block of reply.content) {
    if (block.type === "text") {
      content.push({ type: "text", text: block.text })
    }
    if (block.type === "thinking") {
      content.push({ type: "thinking", thinking: block.thinking })
    }
  }

  return {
    id,
    role: "assistant",
    content,
    provider: reply.provider,
    model: reply.model,
    createdAt: reply.timestamp,
  }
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
