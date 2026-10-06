/**
 * Chats (Phase 3).
 *
 *   chat   one conversation between a user and one of their agents.
 *          An agent can have many; each has its own history.
 *
 * A chat's messages aren't columns here: they're events in the event log
 * (added in 3.3, with the runs), read back in order.
 */
import { sql } from "drizzle-orm"
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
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
