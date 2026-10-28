/**
 * Memory (Phase 4): the core documents agents keep about you.
 *
 *   memory_document           one Markdown document, where it is and what it says now
 *   memory_document_version   every change to it: what kind, the lines added and
 *                             removed, who made it, in which run, and why
 *
 * A version keeps the change, not a copy of the whole document. A create
 * keeps the document as it was created; every later change keeps a diff
 * from the version before. Any version's text is those changes replayed:
 *
 *   v1  create   content "## Preferences\n- Short answers."      by agent a1, run r1
 *   v2  edit     patch   "+- No emoji."                          by agent a1, run r4
 *   v3  edit     patch   "-- Short answers.\n+- Very short."     by you
 *   v4  delete   patch   (every line removed)                    by you
 *   v5  restore  patch   (v3's lines back)                       by you
 *
 * A document is shared by all your agents (`agentId` null), or one agent's
 * own (its path starts with /memories/agent/):
 *
 *   userId  agentId  path                       version
 *   alice   null     /memories/USER.md          7
 *   alice   a1       /memories/agent/AGENT.md   2
 *
 * Deleting a document keeps it and its history, marked deleted, so it can be
 * restored. Deleting the user deletes their documents; deleting an agent
 * deletes its own.
 *
 * Used by: @app/memory (parts/core-docs.ts)
 */
import { sql } from "drizzle-orm"
import {
  bigint,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { agent } from "./agents.ts"
import { user } from "./auth.ts"

/** What a version did to its document. */
export type DocumentOperation = "create" | "edit" | "delete" | "rename" | "restore" | "redact"

export const memoryDocument = pgTable(
  "memory_document",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),

    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),

    /** Null: shared by all the user's agents. Otherwise this agent's own. */
    agentId: text("agent_id").references(() => agent.id, { onDelete: "cascade" }),

    /** e.g. "/memories/USER.md". */
    path: text("path").notNull(),

    content: text("content").notNull(),

    /** 1 when created, one more with every change. */
    version: integer("version").notNull(),

    /** Set when deleted: the document is gone, its history isn't. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),

    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // One document per path: per user for shared ones, per agent for private ones.
    uniqueIndex("memory_document_path").on(table.userId, sql`coalesce(${table.agentId}, '')`, table.path),
    index("memory_document_agent_id").on(table.agentId),
  ],
)

export const memoryDocumentVersion = pgTable(
  "memory_document_version",
  {
    documentId: bigint("document_id", { mode: "number" })
      .notNull()
      .references(() => memoryDocument.id, { onDelete: "cascade" }),

    version: integer("version").notNull(),

    /** create, edit, delete, rename, restore or redact. */
    operation: text("operation").$type<DocumentOperation>().notNull(),

    /** Where the document is after this change. Differs from the version before only for a rename. */
    path: text("path").notNull(),

    /** create only: the document as it was created. */
    content: text("content"),

    /** edit, delete, restore: the lines added and removed since the version before, as a unified diff. */
    patch: text("patch"),

    /** The agent that made the change. Null: you did, in the app. No foreign key: the history outlives the agent. */
    agentId: text("agent_id"),

    /** The run it happened in, to find the chat that taught it. Null for your own edits. */
    runId: text("run_id"),

    /** Why it changed, e.g. "you said you prefer short answers". Can be empty. */
    reason: text("reason").notNull().default(""),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.documentId, table.version] })],
)
