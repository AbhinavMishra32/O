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
 *                A tool call streams by its toolCallId instead (4.1):
 *
 *                  TOOL_CALL_START { toolCallId: "t1", toolCallName: "memory", parentMessageId: "a2" }
 *                  TOOL_CALL_ARGS  { toolCallId: "t1", delta: "{\"command\":" }
 *                  TOOL_CALL_END   { toolCallId: "t1" }
 *
 *                then message.completed saves the call (assistant "a2" with
 *                toolCalls), and once it has run, its result (role "tool").
 *
 *                What the call is doing, in words, streams alongside it as
 *                AG-UI's CUSTOM event (AG-UI has no field for it), growing as
 *                the model writes it (4.2):
 *
 *                  CUSTOM { name: "tool.activity", value: { toolCallId: "t1", activity: "Finding your ch" } }
 *                  CUSTOM { name: "tool.activity", value: { toolCallId: "t1", activity: "Finding your chat model files" } }
 *
 *                The saved call keeps the finished words in its metadata
 *                (`toolActivity`, see messages.ts).
 *
 *                While a tool runs, what it has so far streams the same way,
 *                the whole text each time (4.2):
 *
 *                  CUSTOM { name: "tool.output", value: { toolCallId: "t1", output: "10\n9\n8" } }
 *
 *                Its saved result (role "tool") replaces it.
 *
 * How saved events go on the wire (AG-UI's RUN_STARTED / RUN_FINISHED /
 * MESSAGES_SNAPSHOT) is decided with the stream itself, in 3.4.
 *
 * Used by: core (EventLog, Runner), the server's stream route, the client.
 */
import type {
  CustomEvent,
  ReasoningMessageContentEvent,
  ReasoningMessageEndEvent,
  ReasoningMessageStartEvent,
  TextMessageContentEvent,
  TextMessageEndEvent,
  TextMessageStartEvent,
  ToolCallArgsEvent,
  ToolCallEndEvent,
  ToolCallStartEvent,
} from "@ag-ui/core"
import type { QueuedMessageInfo, RunInfo } from "./chats.ts"
import type { Message, ToolActivityWords } from "./messages.ts"

export type SavedEventData =
  | { type: "message.completed"; message: Message }
  | { type: "run.queued"; run: RunInfo }
  | { type: "run.started"; run: RunInfo }
  /** completed, failed or cancelled: see run.status and run.stopReason. */
  | { type: "run.finished"; run: RunInfo }

/** What a tool call is doing, in words, as it streams. */
export interface ToolActivity extends ToolActivityWords {
  toolCallId: string
  /** Arguments that only exist to write these words; the app hides them from the call's input. */
  labelKeys?: string[]
}

/** A tool call's words, live. AG-UI's CUSTOM event, named "tool.activity". */
export type ToolActivityEvent = CustomEvent & { name: "tool.activity"; value: ToolActivity }

/** What a running tool has so far: the whole text each time, not a piece. */
export interface ToolOutput {
  toolCallId: string
  output: string
}

/** A running tool's output, live. AG-UI's CUSTOM event, named "tool.output". */
export type ToolOutputEvent = CustomEvent & { name: "tool.output"; value: ToolOutput }

/** What a running tool shows besides text, by key: a key that comes again replaces what it had. */
export interface ToolShown {
  toolCallId: string
  shown: Record<string, unknown>
}

/** What a running tool shows, live. AG-UI's CUSTOM event, named "tool.shown". Saved in its message's metadata.shown. */
export type ToolShownEvent = CustomEvent & { name: "tool.shown"; value: ToolShown }

/** The name of the CUSTOM event that takes away what a reply was still writing. */
export const STEER_CUT_EVENT = "steer.cut"

/**
 * A reply cut short because you steered: the messages and tool calls (by id)
 * it was still writing. None of them is saved, so the apps drop them.
 */
export type SteerCutEvent = CustomEvent & { name: typeof STEER_CUT_EVENT; value: { ids: string[] } }

/** AG-UI's streaming events: text, thinking, tool calls, what a call is doing, and what it has so far. */
export type LiveEventData =
  | TextMessageStartEvent
  | TextMessageContentEvent
  | TextMessageEndEvent
  | ReasoningMessageStartEvent
  | ReasoningMessageContentEvent
  | ReasoningMessageEndEvent
  | ToolCallStartEvent
  | ToolCallArgsEvent
  | ToolCallEndEvent
  | ToolActivityEvent
  | ToolOutputEvent
  | ToolShownEvent
  | SteerCutEvent

/** Which chat and run an event belongs to. Every event has these. */
interface EventPlace {
  chatId: string
  runId: string
}

export type SavedEvent = SavedEventData & EventPlace & { id: number; createdAt: number }

export type LiveEvent = LiveEventData & EventPlace

/** What's waiting for the agent in a chat, whole, each time it changes. Not saved: the app reads it on opening. */
export interface ChatQueueEvent {
  type: "chat.queue"
  chatId: string
  queued: QueuedMessageInfo[]
}

/** Anything on the stream. */
export type StreamEvent = SavedEvent | LiveEvent | ChatQueueEvent
