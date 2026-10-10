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

/**
 * What a tool call is doing, in words (4.2): one sentence while it runs, one
 * once it worked. A saved tool call keeps them in its message's metadata, by
 * call id:
 *
 *   { role: "assistant", toolCalls: [t1…],
 *     metadata: { toolActivity: { t1: { activity: "Finding your chat model files",
 *                                       activityDone: "Found your chat model files" } } } }
 */
export interface ToolActivityWords {
  /** While it runs: "Finding your chat model files". */
  activity: string
  /** Once it worked: "Found your chat model files". */
  activityDone?: string
}

/**
 * A tool's result. AG-UI also allows a list of parts; ours are always text.
 * One that came back because you pressed Stop is marked `metadata: { stopped: true }`
 * and has no `error`: stopped isn't failed.
 */
export type ToolMessage = AGUIToolMessage & { content: string }

/** The kinds of AG-UI message a chat holds today. */
export type Message = UserMessage | AssistantMessage | ReasoningMessage | ToolMessage
