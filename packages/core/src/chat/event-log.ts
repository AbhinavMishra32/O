/**
 * The event log: the record of every chat, and the live push to the apps.
 *
 * Two jobs, one class, because they must happen in this order:
 *
 *   save(...)   1. write the event to the `event` table (it gets the next id)
 *               2. then push it to that user's open streams
 *
 *   live(...)   push a word-by-word delta without saving it. The deltas of a
 *               running reply are kept in memory, so a device that connects
 *               mid-reply can catch up (liveSoFar). They're dropped when the
 *               run ends (endLive): the saved message.completed replaces them.
 *
 * A reconnecting device asks after(lastId) for the saved events it missed,
 * plus liveSoFar() for replies still being written.
 *
 * Every listener belongs to one user and only ever hears that user's events.
 *
 * Uses:    @app/protocol (SavedEvent, LiveEvent, StreamEvent, Message), db `event` table
 * Used by: chat/chat-service.ts (messages), chat/run-service.ts (run events),
 *          chat/runner.ts (reply events), server routes/stream.ts (subscribe, after, liveSoFar)
 * Built:   save, after, messages in 3.3 · live, subscribe, liveSoFar in 3.4
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import type {
  LiveEvent,
  LiveEventData,
  Message,
  SavedEvent,
  SavedEventData,
  StreamEvent,
} from "@app/protocol"
import { and, asc, eq, gt } from "drizzle-orm"

export type StreamListener = (event: StreamEvent) => void

const table = schema.event

export class EventLog {
  private db: DB

  constructor(db: DB) {
    this.db = db
  }

  /** Stores the event, then pushes it to the user's streams (pushing: 3.4). */
  save(userId: string, chatId: string, runId: string, data: SavedEventData): SavedEvent {
    const row = this.db
      .insert(table)
      .values({ userId, chatId, runId, type: data.type, data })
      .returning()
      .get()
    return toSavedEvent(row)
  }

  /** The user's saved events with an id above `lastId`, oldest first. */
  after(userId: string, lastId: number): SavedEvent[] {
    const rows = this.db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), gt(table.id, lastId)))
      .orderBy(asc(table.id))
      .all()

    const events: SavedEvent[] = []
    for (const row of rows) {
      events.push(toSavedEvent(row))
    }
    return events
  }

  /** The chat's messages in order, read from its message.completed events. */
  messages(chatId: string): Message[] {
    const rows = this.db
      .select()
      .from(table)
      .where(and(eq(table.chatId, chatId), eq(table.type, "message.completed")))
      .orderBy(asc(table.id))
      .all()

    const messages: Message[] = []
    for (const row of rows) {
      if (row.data.type === "message.completed") {
        messages.push(row.data.message)
      }
    }
    return messages
  }

  /** Pushes a delta to the user's streams and keeps it until the run ends. */
  live(_userId: string, _chatId: string, _runId: string, _data: LiveEventData): void {
    throw new Error("not built yet: 3.4")
  }

  /** Forgets a finished run's deltas. */
  endLive(_runId: string): void {
    throw new Error("not built yet: 3.4")
  }

  /** The deltas of the user's replies that are still being written. */
  liveSoFar(_userId: string): LiveEvent[] {
    throw new Error("not built yet: 3.4")
  }

  /** Calls `listener` for each of the user's events from now on. Returns "stop listening". */
  subscribe(_userId: string, _listener: StreamListener): () => void {
    throw new Error("not built yet: 3.4")
  }
}

/** A row as the apps receive it: the event, plus where it belongs and its id. */
function toSavedEvent(row: typeof table.$inferSelect): SavedEvent {
  return {
    ...row.data,
    id: row.id,
    chatId: row.chatId,
    runId: row.runId,
    createdAt: row.createdAt.getTime(),
  }
}
