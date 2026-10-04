/**
 * An agent's memory: documents it keeps for itself between conversations,
 * like "user.md" (what it knows about you) or "projects.md".
 *
 * A new agent's memory is empty. From Phase 4 the agent reads and writes these
 * documents with memory tools; you can also see and edit them on its page.
 * Instructions are a different thing: you write those, the agent doesn't.
 *
 * Documents are rows in the `memory` table, one per (agent, name).
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import { and, asc, eq } from "drizzle-orm"
import { InvalidRequestError, NotFoundError } from "../errors.ts"
import type { AgentService } from "./service.ts"

/** A document in the list: its name and size, not its content. */
export interface MemorySummary {
  name: string
  bytes: number
  updatedAt: Date
}

export interface MemoryDocument {
  name: string
  content: string
  updatedAt: Date
}

/** Memory is read into the agent's context, so each document is capped. */
export const MAX_MEMORY_BYTES = 100_000

/** Like a file name: "user.md", "project-notes.md". Starts with a letter or digit, at most 100 characters. */
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

const table = schema.memory

export class MemoryService {
  private db: DB
  private agents: AgentService

  constructor(db: DB, agents: AgentService) {
    this.db = db
    this.agents = agents
  }

  list(userId: string, agentId: string): MemorySummary[] {
    this.agents.checkOwnership(userId, agentId)

    const rows = this.db.select().from(table).where(eq(table.agentId, agentId)).orderBy(asc(table.name)).all()

    const documents: MemorySummary[] = []
    for (const row of rows) {
      documents.push({
        name: row.name,
        bytes: Buffer.byteLength(row.content, "utf8"),
        updatedAt: row.updatedAt,
      })
    }
    return documents
  }

  read(userId: string, agentId: string, name: string): MemoryDocument {
    this.agents.checkOwnership(userId, agentId)

    const row = this.db.select().from(table).where(this.rowFor(agentId, name)).get()
    if (!row) {
      throw new NotFoundError(`No memory called ${name}`)
    }
    return { name: row.name, content: row.content, updatedAt: row.updatedAt }
  }

  /** Creates the document, or replaces its content if it exists. */
  write(userId: string, agentId: string, name: string, content: string) {
    this.agents.checkOwnership(userId, agentId)
    checkName(name)
    checkSize(name, content)

    const values = { content, updatedAt: new Date() }

    const existing = this.db.select().from(table).where(this.rowFor(agentId, name)).get()
    if (existing) {
      this.db.update(table).set(values).where(this.rowFor(agentId, name)).run()
      return
    }

    this.db
      .insert(table)
      .values({ agentId, name, ...values })
      .run()
  }

  remove(userId: string, agentId: string, name: string) {
    this.agents.checkOwnership(userId, agentId)

    const existing = this.db.select().from(table).where(this.rowFor(agentId, name)).get()
    if (!existing) {
      throw new NotFoundError(`No memory called ${name}`)
    }
    this.db.delete(table).where(this.rowFor(agentId, name)).run()
  }

  /** The WHERE condition for one document of one agent. */
  private rowFor(agentId: string, name: string) {
    return and(eq(table.agentId, agentId), eq(table.name, name))
  }
}

function checkName(name: string) {
  if (!NAME_PATTERN.test(name)) {
    throw new InvalidRequestError(
      "Memory names can use letters, numbers, '.', '_' and '-', start with a letter or number, and be at most 100 characters",
    )
  }
}

function checkSize(name: string, content: string) {
  const size = Buffer.byteLength(content, "utf8")
  if (size > MAX_MEMORY_BYTES) {
    throw new InvalidRequestError(`${name} is too long (${size} bytes, max ${MAX_MEMORY_BYTES})`)
  }
}
