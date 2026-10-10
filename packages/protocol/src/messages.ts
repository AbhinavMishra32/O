/**
 * Messages: what's said in a chat. These are AG-UI's message types (@ag-ui/core).
 *
 * In AG-UI, one reply from the agent is not one message with blocks inside:
 * each block is its own message, in order, with its own id.
 *
 *   you:    { role: "user",      content: "hi" }
 *   agent:  { role: "reasoning", content: "They said hi." }    ← its thinking
 *           { role: "assistant", content: "Hello!" }           ← its text
 *
 * A tool call is an assistant message of its own, with `toolCalls` and no
 * text; its result is a `role: "tool"` message naming the call (4.1):
 *
 *   agent:  { role: "assistant", toolCalls: [{ id: "t1", function: { name: "memory", arguments: "{…}" } }] }
 *   tool:   { role: "tool", toolCallId: "t1", content: "Saved." }
 *
 * Used by: events.ts (message.completed), core (EventLog, Runner, PiRuntime),
 * and the client's chat thread.
 */
import type {
  ToolMessage as AGUIToolMessage,
  AssistantMessage,
  ReasoningMessage,
  UserMessage,
} from "@ag-ui/core"

export type { AssistantMessage, ReasoningMessage, UserMessage }

/** A tool's result. AG-UI also allows a list of parts; ours are always text. */
export type ToolMessage = AGUIToolMessage & { content: string }

/** The kinds of AG-UI message a chat holds today. */
export type Message = UserMessage | AssistantMessage | ReasoningMessage | ToolMessage
