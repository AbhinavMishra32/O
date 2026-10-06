/**
 * Events: what the server streams to the apps over GET /api/stream.
 *
 * Two kinds:
 *
 *   SavedEvent   stored in the database first, then sent. It has an `id` that
 *                only goes up. After a reconnect the app says "I last saw 41"
 *                and gets 42, 43… This is the record of the chat.
 *
 *   LiveEvent    sent, never stored: the reply arriving word by word. These
 *                are AG-UI's streaming events. Every one names the message it
 *                belongs to, and the app appends each delta to that message:
 *
 *                  REASONING_MESSAGE_START   { messageId: "r1" }
 *                  REASONING_MESSAGE_CONTENT { messageId: "r1", delta }
 *                  REASONING_MESSAGE_END     { messageId: "r1" }
 *                  TEXT_MESSAGE_START        { messageId: "a1", role: "assistant" }
 *                  TEXT_MESSAGE_CONTENT      { messageId: "a1", delta }
 *                  TEXT_MESSAGE_END          { messageId: "a1" }
 *
 *                When a message ends, a saved message.completed with the
 *                same id holds its full content.
 *
 * How saved events go on the wire (AG-UI's RUN_STARTED / RUN_FINISHED /
 * MESSAGES_SNAPSHOT) is decided with the stream itself, in 3.4.
 *
 * Used by: core (EventLog, Runner), the server's stream route, the client.
 */
import type {
  ReasoningMessageContentEvent,
  ReasoningMessageEndEvent,
  ReasoningMessageStartEvent,
  TextMessageContentEvent,
  TextMessageEndEvent,
  TextMessageStartEvent,
} from "@ag-ui/core"
import type { RunInfo } from "./chats.ts"
import type { Message } from "./messages.ts"

export type SavedEventData =
  | { type: "message.completed"; message: Message }
  | { type: "run.queued"; run: RunInfo }
  | { type: "run.started"; run: RunInfo }
  /** completed, failed or cancelled: see run.status and run.stopReason. */
  | { type: "run.finished"; run: RunInfo }

/** AG-UI's streaming events for text and thinking. Tool calls join in Phase 4. */
export type LiveEventData =
  | TextMessageStartEvent
  | TextMessageContentEvent
  | TextMessageEndEvent
  | ReasoningMessageStartEvent
  | ReasoningMessageContentEvent
  | ReasoningMessageEndEvent

/** Which chat and run an event belongs to. Every event has these. */
interface EventPlace {
  chatId: string
  runId: string
}

export type SavedEvent = SavedEventData & EventPlace & { id: number; createdAt: number }

export type LiveEvent = LiveEventData & EventPlace

/** Anything on the stream. */
export type StreamEvent = SavedEvent | LiveEvent
