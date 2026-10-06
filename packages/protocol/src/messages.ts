/**
 * Messages: what's said in a chat.
 *
 * A message is a list of content blocks, the same shape pi and Anthropic use.
 * One reply can hold thinking and text, in the order they happened. Tool calls
 * and tool results join in Phase 4.
 *
 * Used by: events.ts (message.completed), core (EventLog, Runner, PiRuntime),
 * and the client's chat thread.
 */

export interface TextBlock {
  type: "text"
  text: string
}

export interface ThinkingBlock {
  type: "thinking"
  thinking: string
}

/** What you type. */
export interface UserMessage {
  id: string
  role: "user"
  content: TextBlock[]
  /** Milliseconds since 1970. */
  createdAt: number
}

/** What the agent replies. Saved once it's finished, or cut short by Stop. */
export interface AssistantMessage {
  id: string
  role: "assistant"
  content: (TextBlock | ThinkingBlock)[]
  /** The model that wrote it, e.g. "anthropic" / "claude-sonnet-4-6". */
  provider: string
  model: string
  createdAt: number
}

export type Message = UserMessage | AssistantMessage
