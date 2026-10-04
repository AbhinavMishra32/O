/**
 * An agent's text files: SOUL.md, USER.md and MEMORY.md.
 *
 * They're stored as rows in the `agent_file` table on the server, one row per
 * file. They're called "files" because that's what they are to the agent (and
 * to you on the agent page), but there's no file system involved.
 *
 * This class doesn't check who owns the agent. AgentService does that first,
 * then calls these methods.
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import { and, eq } from "drizzle-orm"
import { InvalidRequestError, NotFoundError } from "../errors.ts"

/** "SOUL.md", "USER.md" or "MEMORY.md". The list itself lives with the table, in packages/db. */
export const AGENT_FILE_NAMES = schema.AGENT_FILE_NAMES
export type AgentFileName = (typeof AGENT_FILE_NAMES)[number]

/**
 * Every file is read into the agent's prompt on every turn (Phase 3), so they
 * can't grow forever. 100 KB is a long document, but a small part of a prompt.
 */
export const MAX_AGENT_FILE_BYTES = 100_000

const table = schema.agentFile

/** Checks a file name that came from outside (e.g. a URL) against the three allowed names. */
export function isAgentFileName(name: string): name is AgentFileName {
  for (const allowed of AGENT_FILE_NAMES) {
    if (name === allowed) {
      return true
    }
  }
  return false
}

export class AgentFiles {
  private db: DB

  constructor(db: DB) {
    this.db = db
  }

  async read(agentId: string, fileName: AgentFileName): Promise<string> {
    const row = this.db.select().from(table).where(this.rowFor(agentId, fileName)).get()
    if (!row) {
      throw new NotFoundError(`${fileName} not found`)
    }
    return row.content
  }

  async write(agentId: string, fileName: AgentFileName, content: string) {
    checkSize(fileName, content)

    const values = { content, updatedAt: new Date() }

    const existing = this.db.select().from(table).where(this.rowFor(agentId, fileName)).get()
    if (existing) {
      this.db.update(table).set(values).where(this.rowFor(agentId, fileName)).run()
      return
    }

    this.db
      .insert(table)
      .values({ agentId, name: fileName, ...values })
      .run()
  }

  /** The WHERE condition for one agent's one file. */
  private rowFor(agentId: string, fileName: AgentFileName) {
    return and(eq(table.agentId, agentId), eq(table.name, fileName))
  }
}

export function checkSize(fileName: AgentFileName, content: string) {
  const size = Buffer.byteLength(content, "utf8")
  if (size > MAX_AGENT_FILE_BYTES) {
    throw new InvalidRequestError(`${fileName} is too long (${size} bytes, max ${MAX_AGENT_FILE_BYTES})`)
  }
}
