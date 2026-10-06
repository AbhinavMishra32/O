/**
 * Events: what the server streams to the apps over GET /api/stream.
 *
 * Two kinds:
 *
 *   SavedEvent   stored in the database first, then sent. It has an `id` that
 *                only goes up. After a reconnect the app says "I last saw 41"
 *                and gets 42, 43… This is the record of the chat.
 *
 *   LiveEvent    sent, never stored: the reply arriving word by word. When the
 *                reply is finished, a saved `message.completed` replaces it.
 *
 * Used by: core (EventLog, Runner), the server's stream route, the client.
 */
import type { RunInfo } from "./chats.ts"
import type { Message } from "./messages.ts"

export type SavedEventData =
  | { type: "message.completed"; message: Message }
  | { type: "run.queued"; run: RunInfo }
  | { type: "run.started"; run: RunInfo }
  /** completed, failed or cancelled: see run.status and run.stopReason. */
  | { type: "run.finished"; run: RunInfo }

export type LiveEventData =
  | { type: "message.started"; messageId: string }
  | { type: "text.delta"; messageId: string; delta: string }
  | { type: "thinking.delta"; messageId: string; delta: string }

/** Which chat and run an event belongs to. Every event has these. */
interface EventPlace {
  chatId: string
  runId: string
}

export type SavedEvent = SavedEventData & EventPlace & { id: number; createdAt: number }

export type LiveEvent = LiveEventData & EventPlace

/** Anything on the stream. */
export type StreamEvent = SavedEvent | LiveEvent
