/**
 * Agents, and their text files.
 *
 *   agent        one row per agent, owned by one user: name, job, model, status
 *   agent_file   the agent's SOUL.md, USER.md and MEMORY.md, one row per file
 *
 * Everything lives in the database on the server. Clients only ever see it
 * through the API.
 */
import { sql } from "drizzle-orm"
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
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

/** The text files every agent has. They're read into its prompt on every turn (Phase 3). */
export const AGENT_FILE_NAMES = ["SOUL.md", "USER.md", "MEMORY.md"] as const

export const agentFile = sqliteTable(
  "agent_file",
  {
    /** Deleting the agent deletes its files. */
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),

    name: text("name", { enum: AGENT_FILE_NAMES }).notNull(),
    content: text("content").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  // One row per (agent, file name): an agent can't have two SOUL.md files.
  (table) => [primaryKey({ columns: [table.agentId, table.name] })],
)
