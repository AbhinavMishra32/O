/**
 * Core documents: Markdown the agent keeps about you, written with its
 * memory tool, readable and editable by you.
 *
 *   /memories/USER.md            shared by all your agents: who you are, how you like things
 *   /memories/GOALS.md           shared: what you're working towards
 *   /memories/PROJECTS.md        shared: what's going on
 *   /memories/PEOPLE/<name>.md   shared: the people who matter, read when needed
 *   /memories/agent/AGENT.md     this agent only: its own conventions and know-how
 *   /memories/agent/…            this agent only: anything else it keeps
 *
 * Facts, preferences, inferences and goals go in their own sections
 * ("## Facts", "## Preferences"…), so guesses are never mistaken for facts.
 *
 * Every change is a new version: what kind of change, the lines added and
 * removed, which agent made it (or you), in which run, and why. Versions
 * keep changes, not copies (changes.ts). Even a deletion is a version, so a
 * deleted document can be restored:
 *
 *   v1  create   "Lives in Berlin."                     by Assistant, run r1
 *   v2  edit     + "Short answers."                     by Assistant, run r4
 *   v3  edit     - "Berlin"  + "Munich"                 by you
 *   v4  delete   every line removed                     by you
 *   v5  restore  v3's lines back                        by you
 *
 * Two ways to take things out for good: redact() removes a piece of text
 * from the document and every version of it (the record of who changed what
 * stays); forget() removes documents and their whole history.
 *
 * Who's asking is the caller's to check (O checks the agent is yours); every
 * query here is filtered by the scope's user, and private documents by its
 * agent too.
 *
 * As a memory part, recall() hands over the shared documents directly under
 * /memories/ and this agent's AGENT.md, pinned (folders like PEOPLE/ are
 * listed, not pinned).
 *
 * Uses:    part.ts, errors.ts, parts/changes.ts, @app/db (memory_document, memory_document_version), drizzle-orm
 * Used by: memory.ts, O's MemoryService (the 2.7 Memory card, until 4.5),
 *          O's memory tool (4.4), the Memory page (4.5)
 * Built:   4.3 (documents and versions) · recall 4.4
 */
import type { DB, DocumentOperation } from "@app/db"
import { schema, storable } from "@app/db"
import { and, asc, desc, eq, isNull, or } from "drizzle-orm"
import { DocumentConflictError, DocumentNotFoundError, InvalidDocumentError } from "../errors.ts"
import type { ForgetTarget, MemoryItem, MemoryPart, RecallQuery, Scope } from "../part.ts"
import { countChanges, diffOf, textAfter, textAt } from "./changes.ts"

/** Where every document lives. */
export const MEMORY_ROOT = "/memories/"

/** Documents under here are the asking agent's own; everything else is shared. */
export const PRIVATE_ROOT = "/memories/agent/"

/** Documents go into the agent's context, so each is capped. */
export const MAX_DOCUMENT_BYTES = 100_000

/** What redacted text becomes, in the document and in every version. */
export const REDACTED = "[redacted]"

/** Each part of a path: "USER.md", "PEOPLE", "notes-2026.md". Like a file name. */
const PATH_PART = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

/** "/memories/PEOPLE/Sam.md" has two parts; more than this is too deep. */
const MAX_PATH_PARTS = 4

const documents = schema.memoryDocument
const versions = schema.memoryDocumentVersion

/** A document in the list: where it is and how big, not its content. */
export interface DocumentSummary {
  /** e.g. "/memories/USER.md" */
  path: string
  /** Shared by all the user's agents, or this agent's own. */
  shared: boolean
  version: number
  bytes: number
  updatedAt: Date
}

/** A document in the list of everything the user has (the Memory page): whose it is, and whether it's deleted. */
export interface DocumentListing extends DocumentSummary {
  /** Null: shared. Otherwise the agent whose own document it is. */
  agentId: string | null
  deleted: boolean
}

export interface DocumentContent {
  path: string
  content: string
  version: number
  updatedAt: Date
}

/** One change to a document, as its history shows it. */
export interface DocumentVersion {
  version: number
  operation: DocumentOperation
  /** Where the document was after this change. */
  path: string
  /** The lines added and removed, as a unified diff. Null when the text didn't change (rename, redact). */
  patch: string | null
  /** How many lines it added and removed. */
  added: number
  removed: number
  /** The agent that made it. Null: you did. */
  agentId: string | null
  /** The run it happened in. Null for your own edits. */
  runId: string | null
  reason: string
  createdAt: Date
}

/**
 * Who is making a change, and why. Kept with the version.
 *
 *   { agentId: "a1", runId: "r4", reason: "you said you prefer short answers" }   an agent, in a chat
 *   BY_YOU                                                                          you, in the app
 */
export interface Change {
  /** The agent making it. Leave out when it's you. */
  agentId?: string
  /** The run it happens in, so the chat that taught it can be found. */
  runId?: string
  reason?: string
}

/** A change you make yourself, in the app. */
export const BY_YOU: Change = {}

type DocumentRow = typeof documents.$inferSelect
type VersionRow = typeof versions.$inferSelect

export class CoreDocsPart implements MemoryPart {
  name = "coreDocs"

  private db: DB

  /** True inside changing(): the rows it reads are locked until the change is committed. */
  private locks: boolean

  constructor(db: DB, locks = false) {
    this.db = db
    this.locks = locks
  }

  /**
   * One change, all of it or none. The document it reads stays locked until
   * it's committed, so two agents (or you) changing it at once take turns:
   * the second sees what the first wrote.
   */
  private async changing(work: (docs: CoreDocsPart) => Promise<void>): Promise<void> {
    await this.db.transaction((tx) => work(new CoreDocsPart(tx, true)))
  }

  // --- As a memory part -----------------------------------------------------

  /**
   * What's always in the agent's context, most important first: its own
   * AGENT.md, then USER.md, GOALS.md, PROJECTS.md, then any other shared
   * document directly under /memories/. Folders (PEOPLE/, agent/notes/…)
   * aren't pinned: they're listed, and read when they matter.
   */
  async recall(scope: Scope, _query: RecallQuery): Promise<MemoryItem[]> {
    const items: MemoryItem[] = []
    for (const row of await this.visibleRows(scope)) {
      if (!isPinned(row.path) || row.content.trim() === "") {
        continue
      }
      items.push({
        id: row.path,
        part: this.name,
        kind: "document",
        text: row.content,
        pinned: true,
        occurredAt: row.updatedAt,
        sourceEventIds: [],
      })
    }

    // Rows come by path; the sort keeps that order among the rest.
    items.sort((a, b) => pinOrder(a.id) - pinOrder(b.id))
    return items
  }

  /**
   * Removes documents and their whole history, for good: everything the
   * user has, or one document by its path. Documents don't come from
   * journal events, so forgetting events changes nothing here.
   */
  async forget(scope: Scope, target: ForgetTarget): Promise<void> {
    if ("everything" in target) {
      await this.db.delete(documents).where(eq(documents.userId, scope.userId))
      return
    }
    if ("itemId" in target) {
      const row = await this.findRow(scope, target.itemId)
      if (row) {
        await this.db.delete(documents).where(eq(documents.id, row.id))
      }
    }
  }

  // --- What the memory tool calls (Anthropic's memory-tool commands) --------

  /** The documents this agent can see: the shared ones and its own, by path. */
  async list(scope: Scope): Promise<DocumentSummary[]> {
    const summaries: DocumentSummary[] = []
    for (const row of await this.visibleRows(scope)) {
      summaries.push({
        path: row.path,
        shared: row.agentId === null,
        version: row.version,
        bytes: Buffer.byteLength(row.content, "utf8"),
        updatedAt: row.updatedAt,
      })
    }
    return summaries
  }

  async view(scope: Scope, path: string): Promise<DocumentContent> {
    const row = await this.getRow(scope, path)
    return { path: row.path, content: row.content, version: row.version, updatedAt: row.updatedAt }
  }

  /** A new document. Refused if one is already there (a deleted one comes back, as a new version). */
  async create(scope: Scope, path: string, text: string, change: Change): Promise<void> {
    await this.changing(async (docs) => {
      checkPath(path)
      const content = storable(text)
      checkSize(path, content)

      const existing = await docs.findRow(scope, path)
      if (existing && existing.deletedAt === null) {
        throw new DocumentConflictError(`${path} already exists. View it, then edit it.`)
      }

      if (existing) {
        await docs.saveVersion(existing, { operation: "create", content }, change)
        return
      }
      const created = (
        await docs.db
          .insert(documents)
          .values({
            userId: scope.userId,
            agentId: agentIdFor(scope, path),
            path,
            content,
            version: 1,
          })
          .onConflictDoNothing()
          .returning()
      )[0]
      // Someone made it a moment ago: the unique index let only theirs in.
      if (created === undefined) {
        throw new DocumentConflictError(`${path} already exists. View it, then edit it.`)
      }
      await docs.addVersionRow(created.id, 1, path, { operation: "create", content }, change)
    })
  }

  /** Replaces `oldText`, which must appear exactly once. */
  async strReplace(
    scope: Scope,
    path: string,
    oldText: string,
    newText: string,
    change: Change,
  ): Promise<void> {
    await this.changing(async (docs) => {
      const row = await docs.getRow(scope, path)

      const times = countOf(row.content, oldText)
      if (times === 0) {
        throw new InvalidDocumentError(`That text isn't in ${path}. View it to see what's there.`)
      }
      if (times > 1) {
        throw new InvalidDocumentError(
          `That text appears ${times} times in ${path}. Include more of the lines around it, so it appears once.`,
        )
      }

      const content = row.content.replace(oldText, () => newText)
      await docs.edit(row, content, change)
    })
  }

  /** Inserts `text` after line `line` (0 = at the top). */
  async insert(scope: Scope, path: string, line: number, text: string, change: Change): Promise<void> {
    await this.changing(async (docs) => {
      const row = await docs.getRow(scope, path)

      const lines = row.content === "" ? [] : row.content.split("\n")
      if (!Number.isInteger(line) || line < 0 || line > lines.length) {
        throw new InvalidDocumentError(
          `${path} has ${lines.length} lines; insert after a line from 0 to ${lines.length}.`,
        )
      }

      const newLines = text.split("\n")
      lines.splice(line, 0, ...newLines)
      await docs.edit(row, lines.join("\n"), change)
    })
  }

  /** Deletes the document. Its history stays, so it can be restored. */
  async delete(scope: Scope, path: string, change: Change): Promise<void> {
    await this.changing(async (docs) => {
      const row = await docs.getRow(scope, path)

      await docs.saveVersion(row, { operation: "delete", content: "" }, change)
      await docs.db.update(documents).set({ deletedAt: new Date() }).where(eq(documents.id, row.id))
    })
  }

  /** Moves the document, with its history. Shared ↔ private when it crosses /memories/agent/. */
  async rename(scope: Scope, from: string, to: string, change: Change): Promise<void> {
    await this.changing(async (docs) => {
      const row = await docs.getRow(scope, from)
      checkPath(to)

      const taken = await docs.findRow(scope, to)
      if (taken && taken.deletedAt === null) {
        throw new DocumentConflictError(`${to} already exists.`)
      }

      // A deleted document at the new path gives way, history and all.
      if (taken) {
        await docs.db.delete(documents).where(eq(documents.id, taken.id))
      }
      await docs.db
        .update(documents)
        .set({ path: to, agentId: agentIdFor(scope, to) })
        .where(eq(documents.id, row.id))
      const moved = { ...row, path: to }
      await docs.saveVersion(
        moved,
        { operation: "rename", content: row.content },
        { ...change, reason: change.reason || `Moved from ${from}` },
      )
    })
  }

  // --- What the Memory page calls -------------------------------------------

  /** Every document the user has: shared, every agent's own, deleted ones too. By path. */
  async listAll(userId: string): Promise<DocumentListing[]> {
    const rows = await this.db
      .select()
      .from(documents)
      .where(eq(documents.userId, userId))
      .orderBy(asc(documents.path))

    const listings: DocumentListing[] = []
    for (const row of rows) {
      listings.push({
        path: row.path,
        shared: row.agentId === null,
        agentId: row.agentId,
        deleted: row.deletedAt !== null,
        version: row.version,
        bytes: Buffer.byteLength(row.content, "utf8"),
        updatedAt: row.updatedAt,
      })
    }
    return listings
  }

  /**
   * You, editing in the app. Refused if someone (an agent) wrote a newer
   * version since you opened it, so your edit never silently overwrites theirs.
   */
  async replace(scope: Scope, path: string, content: string, expectedVersion: number): Promise<void> {
    await this.changing(async (docs) => {
      const row = await docs.getRow(scope, path)
      if (row.version !== expectedVersion) {
        throw new DocumentConflictError(
          `${path} changed while you were editing it (now version ${row.version}). Reload it and try again.`,
        )
      }

      await docs.edit(row, content, BY_YOU)
    })
  }

  /** Every change, newest first. Works for deleted documents too. */
  async history(scope: Scope, path: string): Promise<DocumentVersion[]> {
    const row = await this.findRow(scope, path)
    if (!row) {
      throw new DocumentNotFoundError(`No document at ${path}`)
    }

    const rows = await this.db
      .select()
      .from(versions)
      .where(eq(versions.documentId, row.id))
      .orderBy(desc(versions.version))

    const history: DocumentVersion[] = []
    for (const version of rows) {
      // A create kept the whole text; shown as every line added.
      let patch = version.patch
      if (version.content !== null) {
        patch = diffOf("", version.content)
      }
      let counts = { added: 0, removed: 0 }
      if (patch !== null) {
        counts = countChanges(patch)
      }
      history.push({
        version: version.version,
        operation: version.operation,
        path: version.path,
        patch,
        added: counts.added,
        removed: counts.removed,
        agentId: version.agentId,
        runId: version.runId,
        reason: version.reason,
        createdAt: version.createdAt,
      })
    }
    return history
  }

  /** The document's text as of `version`, rebuilt from its changes. */
  async viewVersion(scope: Scope, path: string, version: number): Promise<string> {
    const row = await this.findRow(scope, path)
    if (!row) {
      throw new DocumentNotFoundError(`No document at ${path}`)
    }
    if (!Number.isInteger(version) || version < 1 || version > row.version) {
      throw new DocumentNotFoundError(`${path} has no version ${version}`)
    }

    return textAt((await this.versionRows(row.id)).slice(0, version))
  }

  /** Makes an earlier version the current one, as a new version, so nothing is lost. Brings back a deleted document. */
  async restore(scope: Scope, path: string, version: number): Promise<void> {
    await this.changing(async (docs) => {
      const row = await docs.findRow(scope, path)
      if (!row) {
        throw new DocumentNotFoundError(`No document at ${path}`)
      }
      const content = await docs.viewVersion(scope, path, version)

      await docs.saveVersion(
        row,
        { operation: "restore", content },
        { reason: `Restored version ${version}` },
      )
    })
  }

  /**
   * Takes `text` out of the document and every version of it, for good:
   * it becomes "[redacted]" everywhere. Who changed what, and when, stays;
   * the redaction is a version too, without the text. For things that
   * should never have been kept: an address, a password.
   */
  async redact(scope: Scope, path: string, text: string, change: Change): Promise<void> {
    await this.changing(async (docs) => {
      const row = await docs.findRow(scope, path)
      if (!row) {
        throw new DocumentNotFoundError(`No document at ${path}`)
      }
      if (text === "") {
        throw new InvalidDocumentError("Say which text to take out.")
      }

      // Every version's text, rebuilt, then with `text` taken out.
      const cleaned: { version: VersionRow; text: string }[] = []
      let found = false
      let current = ""
      for (const version of await docs.versionRows(row.id)) {
        current = textAfter(current, version)
        const cleanedText = current.replaceAll(text, REDACTED)
        if (cleanedText !== current) {
          found = true
        }
        cleaned.push({ version, text: cleanedText })
      }
      if (!found) {
        throw new InvalidDocumentError(`That text isn't in ${path} or its history.`)
      }

      // Each change made again, between the cleaned texts.
      let before = ""
      for (const { version, text: after } of cleaned) {
        await docs.db
          .update(versions)
          .set(cleanedChange(version, before, after))
          .where(and(eq(versions.documentId, row.id), eq(versions.version, version.version)))
        before = after
      }

      const content = row.content.replaceAll(text, REDACTED)
      const reason = change.reason || "Took some text out"
      await docs.saveVersion(row, { operation: "redact", content }, { ...change, reason })
    })
  }

  // --- Rows -------------------------------------------------------------------

  /** The documents this agent can see, not deleted, by path. */
  private async visibleRows(scope: Scope): Promise<DocumentRow[]> {
    return await this.db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.userId, scope.userId),
          or(isNull(documents.agentId), eq(documents.agentId, scope.agentId)),
          isNull(documents.deletedAt),
        ),
      )
      .orderBy(asc(documents.path))
  }

  /** The document at `path` for this scope, deleted or not. */
  private async findRow(scope: Scope, path: string): Promise<DocumentRow | undefined> {
    const agentId = agentIdFor(scope, path)

    let whose = isNull(documents.agentId)
    if (agentId !== null) {
      whose = eq(documents.agentId, agentId)
    }

    const query = this.db
      .select()
      .from(documents)
      .where(and(eq(documents.userId, scope.userId), whose, eq(documents.path, path)))
      .limit(1)
    if (this.locks) {
      return (await query.for("update"))[0]
    }
    return (await query)[0]
  }

  /** The document at `path`, which must exist and not be deleted. */
  private async getRow(scope: Scope, path: string): Promise<DocumentRow> {
    const row = await this.findRow(scope, path)
    if (!row || row.deletedAt !== null) {
      throw new DocumentNotFoundError(`No document at ${path}`)
    }
    return row
  }

  /** The document's versions, oldest first. */
  private async versionRows(documentId: number): Promise<VersionRow[]> {
    return await this.db
      .select()
      .from(versions)
      .where(eq(versions.documentId, documentId))
      .orderBy(asc(versions.version))
  }

  /** An edit: new text, kept as the lines that changed. Call inside changing(). */
  private async edit(row: DocumentRow, text: string, change: Change): Promise<void> {
    const content = storable(text)
    checkSize(row.path, content)
    await this.saveVersion(row, { operation: "edit", content }, change)
  }

  /**
   * The document's next version: its new text on the document, and the
   * change in its history. Call inside a transaction.
   */
  private async saveVersion(
    row: DocumentRow,
    next: { operation: DocumentOperation; content: string },
    change: Change,
  ): Promise<void> {
    const version = row.version + 1
    await this.db
      .update(documents)
      .set({ content: next.content, version, deletedAt: null, updatedAt: new Date() })
      .where(eq(documents.id, row.id))
    await this.addVersionRow(row.id, version, row.path, next, change, row.content)
  }

  /**
   * One row of history. A create keeps the whole text; an edit, delete or
   * restore keeps the diff from `before`; a rename or a redaction keeps no text.
   */
  private async addVersionRow(
    documentId: number,
    version: number,
    path: string,
    next: { operation: DocumentOperation; content: string },
    change: Change,
    before = "",
  ): Promise<void> {
    let content: string | null = null
    let patch: string | null = null
    if (next.operation === "create") {
      content = next.content
    } else if (next.operation === "edit" || next.operation === "delete" || next.operation === "restore") {
      patch = diffOf(before, next.content)
    }

    await this.db.insert(versions).values({
      documentId,
      version,
      operation: next.operation,
      path,
      content,
      patch,
      agentId: change.agentId ?? null,
      runId: change.runId ?? null,
      reason: change.reason ?? "",
    })
  }
}

/** A version's change, made again between texts with something taken out. */
function cleanedChange(version: VersionRow, before: string, after: string): Partial<VersionRow> {
  if (version.content !== null) {
    return { content: after }
  }
  if (version.patch !== null) {
    return { patch: diffOf(before, after) }
  }
  return {}
}

/** The agent's own notes on how it works. Pinned, like the shared documents. */
export const AGENT_DOCUMENT = "/memories/agent/AGENT.md"

/** The pinned documents that come first, in this order. Any other comes after them, by path. */
const PIN_ORDER = [AGENT_DOCUMENT, "/memories/USER.md", "/memories/GOALS.md", "/memories/PROJECTS.md"]

/** AGENT.md, and shared documents directly under /memories/ (not in a folder). */
function isPinned(path: string): boolean {
  if (path === AGENT_DOCUMENT) {
    return true
  }
  const name = path.slice(MEMORY_ROOT.length)
  return !path.startsWith(PRIVATE_ROOT) && !name.includes("/")
}

function pinOrder(path: string): number {
  const position = PIN_ORDER.indexOf(path)
  if (position === -1) {
    return PIN_ORDER.length
  }
  return position
}

/** Whose a path is: null for shared, the asking agent's id for /memories/agent/…. */
function agentIdFor(scope: Scope, path: string): string | null {
  if (path.startsWith(PRIVATE_ROOT)) {
    return scope.agentId
  }
  return null
}

/** "/memories/USER.md", "/memories/PEOPLE/Sam.md": under /memories/, plain names, not too deep. */
function checkPath(path: string): void {
  const problem = `${path} isn't a document path. Use one like /memories/USER.md or /memories/agent/notes.md.`
  if (!path.startsWith(MEMORY_ROOT)) {
    throw new InvalidDocumentError(problem)
  }

  const parts = path.slice(MEMORY_ROOT.length).split("/")
  if (parts.length > MAX_PATH_PARTS) {
    throw new InvalidDocumentError(`${path} is too deep.`)
  }
  for (const part of parts) {
    if (!PATH_PART.test(part)) {
      throw new InvalidDocumentError(problem)
    }
  }

  // /memories/agent is the folder of the agent's own documents, not a document.
  if (`${path}/` === PRIVATE_ROOT) {
    throw new InvalidDocumentError(problem)
  }
}

function checkSize(path: string, content: string): void {
  const size = Buffer.byteLength(content, "utf8")
  if (size > MAX_DOCUMENT_BYTES) {
    throw new InvalidDocumentError(
      `${path} would be too long (${size} bytes, at most ${MAX_DOCUMENT_BYTES}).`,
    )
  }
}

/** How many times `part` appears in `text`, not overlapping. */
function countOf(text: string, part: string): number {
  if (part === "") {
    return 0
  }
  let count = 0
  let from = text.indexOf(part)
  while (from !== -1) {
    count++
    from = text.indexOf(part, from + part.length)
  }
  return count
}
