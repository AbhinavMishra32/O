/**
 * Agents: each row is one agent that belongs to one user.
 *
 * Only things we need to *look up or list* live here (name, job, model,
 * status). What the agent *reads as text* (its soul, what it knows about you,
 * its memory) lives in files in its folder on disk. See core/agents/home.ts.
 */
import { sql } from "drizzle-orm"
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { user } from "./auth.ts"

/** What an agent is doing right now. Only "idle" is used until chat arrives in Phase 3. */
export const AGENT_STATUSES = ["idle", "thinking", "working", "waiting", "blocked"] as const

const now = sql`(unixepoch() * 1000)`

export const agent = sqliteTable(
  "agent",
  {
    /** A UUIDv7: random, but sorts by creation time. Made by core, never by the client. */
    id: text("id").primaryKey(),

    /** The owner. Deleting the user deletes their agents. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),

    /** e.g. "Researcher". Unique per user, because agents will message each other by name. */
    name: text("name").notNull(),

    /** One or two sentences: what this agent is for. */
    job: text("job").notNull().default(""),

    /** The model it thinks with, e.g. provider "anthropic", model "claude-sonnet-4-6". Null = not chosen yet. */
    provider: text("provider"),
    model: text("model"),

    status: text("status", { enum: AGENT_STATUSES }).notNull().default("idle"),

    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (table) => [
    index("agent_user_id").on(table.userId),
    uniqueIndex("agent_user_name").on(table.userId, table.name),
  ],
)
