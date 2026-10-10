/**
 * Agents.
 *
 *   agent    the agent's definition, owned by one user: name, description,
 *            instructions (its system prompt) and model
 *
 * Their memory is in memory.ts.
 *
 * An agent has no status column. Whether it's busy is a property of its runs
 * (Phase 3), not of the agent.
 */
import { sql } from "drizzle-orm"
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { user } from "./auth.ts"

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

    /** One line on what it's for. Shown on its card, and read by other agents deciding whom to ask. */
    description: text("description").notNull().default(""),

    /** Its system prompt, in Markdown: who it is, how it works, its rules. */
    instructions: text("instructions").notNull().default(""),

    /** The model it thinks with, e.g. provider "anthropic", model "claude-sonnet-4-6". Null = not chosen yet. */
    provider: text("provider"),
    model: text("model"),

    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (table) => [
    index("agent_user_id").on(table.userId),
    uniqueIndex("agent_user_name").on(table.userId, table.name),
  ],
)
