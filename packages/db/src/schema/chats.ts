/**
 * Chats (Phase 3).
 *
 *   chat    one conversation between a user and one of their agents.
 *           An agent can have many; each has its own history.
 *   run     one turn: the agent answering one message. Has the status.
 *           The table is also the queue: queued runs wait here.
 *   event   the record of every chat, in order: messages and run changes.
 *           Its id only goes up, so "everything after 41" is one query.
 *
 * A chat's messages aren't columns: they're its message.completed events,
 * read back in order. Deleting a chat deletes its runs and events.
 */
import type { RunStatus, SavedEventData, StopReason } from "@app/protocol"
import { sql } from "drizzle-orm"
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { agent } from "./agents.ts"
import { user } from "./auth.ts"

const now = sql`(unixepoch() * 1000)`

export const chat = sqliteTable(
  "chat",
  {
    /** A UUIDv7, made by core. */
    id: text("id").primaryKey(),

    /** The owner. Kept on the chat (not only on its agent) so every query can filter by it directly. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),

    /** Deleting the agent deletes its chats. */
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),

    title: text("title").notNull(),

    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
    /** Moves forward with every message, so the most recent chats list first. */
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (table) => [index("chat_agent_id").on(table.agentId)],
)

export const run = sqliteTable(
  "run",
  {
    /** A UUIDv7, made by core. */
    id: text("id").primaryKey(),

    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),

    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),

    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),

    /** queued → running → completed | failed | cancelled */
    status: text("status").$type<RunStatus>().notNull(),
    /** Set when the run ends. */
    stopReason: text("stop_reason").$type<StopReason>(),
    /** What went wrong, when it failed. */
    error: text("error"),

    /** The app's id for the message this run answers. The same one twice → the same run. */
    clientMessageId: text("client_message_id").notNull(),

    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("run_chat_id").on(table.chatId),
    /** Finding queued and running runs is what the runner does all day. */
    index("run_status").on(table.status),
    uniqueIndex("run_chat_client_message").on(table.chatId, table.clientMessageId),
  ],
)

export const event = sqliteTable(
  "event",
  {
    /** Counts up: 1, 2, 3… across everyone. A device remembers the last one it saw. */
    id: integer("id").primaryKey({ autoIncrement: true }),

    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),

    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),

    runId: text("run_id")
      .notNull()
      .references(() => run.id, { onDelete: "cascade" }),

    /** Copied out of `data` so it can be filtered on, e.g. "message.completed". */
    type: text("type").$type<SavedEventData["type"]>().notNull(),
    /** The whole event, as JSON. */
    data: text("data", { mode: "json" }).$type<SavedEventData>().notNull(),

    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (table) => [
    /** "This user's events after 41" (reconnects). */
    index("event_user_id").on(table.userId, table.id),
    /** "This chat's messages" (history). */
    index("event_chat_id").on(table.chatId, table.type),
  ],
)
