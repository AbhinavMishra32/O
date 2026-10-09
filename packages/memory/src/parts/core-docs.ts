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
 * Every write is a new version, with who made it and why; nothing is ever
 * overwritten. You can see the history and roll back.
 *
 * As a memory part, recall() hands over the shared documents and this
 * agent's AGENT.md, pinned (PEOPLE/ is listed, not pinned).
 *
 * Replaces 2.7's MemoryService (core/agents/memory.ts) in 4.3.
 *
 * Uses:    part.ts, @app/db (memory_document, memory_document_version, from 4.3)
 * Used by: memory.ts, O's memory tool (core/tools/memory-tool.ts), the server's memory routes
 * Built:   4.3 (documents and versions) · 4.4 (recall)
 */
import type { DB } from "@app/db"
import type { ForgetTarget, MemoryItem, MemoryPart, RecallQuery, Scope } from "../part.ts"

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

export interface DocumentContent {
  path: string
  content: string
  version: number
}

/** One earlier (or the current) version of a document. */
export interface DocumentVersion {
  version: number
  content: string
  /** "you", or the name of the agent that wrote it. */
  author: string
  /** Why it changed, e.g. "you said you prefer short answers". */
  reason: string
  createdAt: Date
}

export class CoreDocsPart implements MemoryPart {
  name = "coreDocs"

  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: read and written from 4.3
  private db: DB

  constructor(db: DB) {
    this.db = db
  }

  // --- As a memory part -----------------------------------------------------

  /** The shared documents and this agent's AGENT.md, pinned. */
  async recall(_scope: Scope, _query: RecallQuery): Promise<MemoryItem[]> {
    throw new Error("not built yet: 4.4")
  }

  async forget(_scope: Scope, _target: ForgetTarget): Promise<void> {
    throw new Error("not built yet: 4.3")
  }

  // --- What the memory tool calls (Anthropic's memory-tool commands) --------

  /** The documents this agent can see: the shared ones and its own. */
  list(_scope: Scope): DocumentSummary[] {
    throw new Error("not built yet: 4.3")
  }

  view(_scope: Scope, _path: string): DocumentContent {
    throw new Error("not built yet: 4.3")
  }

  create(_scope: Scope, _path: string, _content: string, _author: string): void {
    throw new Error("not built yet: 4.3")
  }

  /** Replaces `oldText`, which must appear exactly once. */
  strReplace(_scope: Scope, _path: string, _oldText: string, _newText: string, _author: string): void {
    throw new Error("not built yet: 4.3")
  }

  /** Inserts `text` after line `line` (0 = at the top). */
  insert(_scope: Scope, _path: string, _line: number, _text: string, _author: string): void {
    throw new Error("not built yet: 4.3")
  }

  delete(_scope: Scope, _path: string, _author: string): void {
    throw new Error("not built yet: 4.3")
  }

  rename(_scope: Scope, _from: string, _to: string, _author: string): void {
    throw new Error("not built yet: 4.3")
  }

  // --- What the Memory page calls -------------------------------------------

  /**
   * You, editing in the app. Refused if someone (an agent) wrote a newer
   * version since you opened it, so your edit never silently overwrites theirs.
   */
  replace(_scope: Scope, _path: string, _content: string, _expectedVersion: number): void {
    throw new Error("not built yet: 4.3")
  }

  /** Every version, newest first. */
  history(_scope: Scope, _path: string): DocumentVersion[] {
    throw new Error("not built yet: 4.3")
  }

  /** Makes an earlier version the current one (as a new version, so nothing is lost). */
  restore(_scope: Scope, _path: string, _version: number): void {
    throw new Error("not built yet: 4.3")
  }
}
