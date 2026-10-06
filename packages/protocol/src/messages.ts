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
 * Tool calls (Phase 4) attach to an assistant message as `toolCalls`, and
 * their results are `role: "tool"` messages.
 *
 * Used by: events.ts (message.completed), core (EventLog, Runner, PiRuntime),
 * and the client's chat thread.
 */
import type { AssistantMessage, ReasoningMessage, UserMessage } from "@ag-ui/core"

export type { AssistantMessage, ReasoningMessage, UserMessage }

/** The kinds of AG-UI message a chat holds today. */
export type Message = UserMessage | AssistantMessage | ReasoningMessage
