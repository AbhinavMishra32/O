/**
 * Chats (Phase 3).
 *
 *   chat    one conversation between a user and one of their agents.
 *           An agent can have many; each has its own history.
 *   run     one turn: the agent answering one message. Has the status.
 *           The table is also the queue: queued runs wait here.
 *   event   the record of every chat, in order: messages and run changes.
 *           Its id only goes up, so "everything after 41" is one query.
 *   chat_summary     a long chat's older runs, summarized (chat/compaction.ts):
 *                    the model reads the latest one instead of the runs it covers.
 *   queued_message   what you said while the agent was working, not yet in front
 *                    of it (chat/message-queue.ts). Reaching the agent makes it a
 *                    message.completed event, and its row goes, in one transaction.
 *   film_piece       a file of a web page the agent used (its HTML, a stylesheet, a picture),
 *                    for the chat to draw the page again (chat/film-pieces.ts).
 *
 * A chat's messages aren't columns: they're its message.completed events,
 * read back in order. Deleting a chat deletes its runs and events.
 */
import type { QueuedDelivery, RunStatus, SavedEventData, StopReason, UserMessage } from "@app/protocol"
import {
  bigint,
  boolean,
  customType,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { agent } from "./agents.ts"
import { user } from "./auth.ts"

export const chat = pgTable(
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

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Moves forward with every message, so the most recent chats list first. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("chat_agent_id").on(table.agentId)],
)

export const run = pgTable(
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

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("run_chat_id").on(table.chatId),
    /** Finding queued and running runs is what the runner does all day. */
    index("run_status").on(table.status),
    uniqueIndex("run_chat_client_message").on(table.chatId, table.clientMessageId),
  ],
)

export const event = pgTable(
  "event",
  {
    /** Counts up: 1, 2, 3… across everyone. A device remembers the last one it saw. */
    id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),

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
    data: jsonb("data").$type<SavedEventData>().notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    /** "This user's events after 41" (reconnects). */
    index("event_user_id").on(table.userId, table.id),
    /** "This chat's messages" (history). */
    index("event_chat_id").on(table.chatId, table.type, table.runId),
    /** Deleting a run finds its events here instead of reading the whole table. */
    index("event_run_id").on(table.runId),
  ],
)

export const chatSummary = pgTable(
  "chat_summary",
  {
    /** A UUIDv7, made by core: the latest sorts last. */
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    /** The last run it covers: runs after it are read as they are. */
    throughRunId: text("through_run_id").notNull(),
    summary: text("summary").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("chat_summary_chat_id").on(table.chatId, table.id)],
)

export const queuedMessage = pgTable(
  "queued_message",
  {
    /** A UUIDv7, made by core: the oldest sorts first. */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    /** steer: at the agent's next step. follow_up: once it's done, as its own turn. */
    delivery: text("delivery").$type<QueuedDelivery>().notNull(),
    /** The message as it will be saved. */
    message: jsonb("message").$type<UserMessage>().notNull(),
    /** The app's id for it: the same one twice → the same message. */
    clientMessageId: text("client_message_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("queued_message_chat_client").on(table.chatId, table.clientMessageId)],
)

const bytes = customType<{ data: Uint8Array }>({ dataType: () => "bytea" })

export const filmPiece = pgTable(
  "film_piece",
  {
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    /** Its fingerprint: a file many pages use is here once. */
    piece: text("piece").notNull(),
    type: text("type").notNull(),
    gzip: boolean("gzip").notNull(),
    data: bytes("data").notNull(),
  },
  (table) => [primaryKey({ columns: [table.chatId, table.piece] })],
)
