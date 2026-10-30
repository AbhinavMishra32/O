/**
 * Your memory, as the Memory page sees it: every document your agents keep
 * about you, shared and each agent's own, with who changed what.
 *
 *   core.memory.list(userId)                              every document, deleted ones too
 *   core.memory.read(userId, { path })                    one, with its content
 *   core.memory.create / save / remove(userId, …)         as you: every change a version
 *   core.memory.history(userId, place)                    who changed it, when, in which chat
 *   core.memory.version(userId, place, 4)                 version 4 and the one before, to compare
 *   core.memory.restore / redact(userId, place, …)
 *
 * A document is found by its place: its path, plus, for an agent's own
 * document (/memories/agent/…), whose it is:
 *
 *   { path: "/memories/USER.md" }
 *   { path: "/memories/agent/AGENT.md", agentId: "a1" }
 *
 * The documents themselves are @app/memory's CoreDocsPart; this adds what the
 * page needs around them: that the agent is yours, the names of the agents
 * that made each change, and the chat each change came from.
 *
 * Uses:    @app/memory (CoreDocsPart), agents/service.ts, chat/run-service.ts
 * Used by: the server's memory routes
 * Built:   4.5 (replaces 2.7's MemoryService, one agent's documents by name)
 */
import {
  BY_YOU,
  type CoreDocsPart,
  type DocumentOperation,
  type DocumentVersion,
  PRIVATE_ROOT,
  type Scope,
} from "@app/memory"
import type { AgentService } from "../agents/service.ts"
import type { RunService } from "../chat/run-service.ts"
import { InvalidRequestError, NotFoundError } from "../errors.ts"

/** Where a document is: its path, and for an agent's own document, whose. */
export interface MemoryPlace {
  path: string
  /** Needed for /memories/agent/… documents; left out for shared ones. */
  agentId?: string
}

/** A document in the list. */
export interface MemoryDocumentInfo {
  path: string
  /** Null: shared by all your agents. */
  agentId: string | null
  /** Whose own document it is, by name. Null when shared. */
  agentName: string | null
  version: number
  bytes: number
  updatedAt: Date
  deleted: boolean
}

export interface MemoryDocument {
  path: string
  agentId: string | null
  content: string
  version: number
  updatedAt: Date
}

/** One change, as the history shows it. */
export interface MemoryChange {
  version: number
  operation: DocumentOperation
  path: string
  /** The agent that made it. Null: you did. */
  agentId: string | null
  /** That agent's name, or null when it's you or the agent has been deleted. */
  agentName: string | null
  /** The chat it happened in, while that chat still exists. */
  chatId: string | null
  reason: string
  added: number
  removed: number
  createdAt: Date
}

/** A version's text and the one before it, to show what changed. */
export interface MemoryVersionText {
  version: number
  before: string
  after: string
}

export class MemoryService {
  private coreDocs: CoreDocsPart
  private agents: AgentService
  private runs: RunService

  constructor(coreDocs: CoreDocsPart, agents: AgentService, runs: RunService) {
    this.coreDocs = coreDocs
    this.agents = agents
    this.runs = runs
  }

  async list(userId: string): Promise<MemoryDocumentInfo[]> {
    const names = await this.agentNames(userId)

    const documents: MemoryDocumentInfo[] = []
    for (const listing of await this.coreDocs.listAll(userId)) {
      let agentName: string | null = null
      if (listing.agentId !== null) {
        agentName = names.get(listing.agentId) ?? null
      }
      documents.push({
        path: listing.path,
        agentId: listing.agentId,
        agentName,
        version: listing.version,
        bytes: listing.bytes,
        updatedAt: listing.updatedAt,
        deleted: listing.deleted,
      })
    }
    return documents
  }

  async read(userId: string, place: MemoryPlace): Promise<MemoryDocument> {
    const scope = await this.scopeFor(userId, place)
    const document = await this.coreDocs.view(scope, place.path)
    return {
      path: document.path,
      agentId: agentIdOf(place),
      content: document.content,
      version: document.version,
      updatedAt: document.updatedAt,
    }
  }

  /** A new document, written by you. */
  async create(userId: string, place: MemoryPlace, content: string): Promise<void> {
    await this.coreDocs.create(await this.scopeFor(userId, place), place.path, content, BY_YOU)
  }

  /** Your edit. Refused if it changed since `expectedVersion` (an agent wrote meanwhile). */
  async save(userId: string, place: MemoryPlace, content: string, expectedVersion: number): Promise<void> {
    await this.coreDocs.replace(await this.scopeFor(userId, place), place.path, content, expectedVersion)
  }

  /** Deletes it; its history stays, so it can be restored. */
  async remove(userId: string, place: MemoryPlace): Promise<void> {
    await this.coreDocs.delete(await this.scopeFor(userId, place), place.path, BY_YOU)
  }

  /** Every change, newest first, with who made it and where. */
  async history(userId: string, place: MemoryPlace): Promise<MemoryChange[]> {
    const versions = await this.coreDocs.history(await this.scopeFor(userId, place), place.path)
    const names = await this.agentNames(userId)

    const changes: MemoryChange[] = []
    for (const version of versions) {
      changes.push(await this.toChange(userId, version, names))
    }
    return changes
  }

  /** Version `version` and the one before it (empty before the first). */
  async version(userId: string, place: MemoryPlace, version: number): Promise<MemoryVersionText> {
    const scope = await this.scopeFor(userId, place)
    const after = await this.coreDocs.viewVersion(scope, place.path, version)

    let before = ""
    if (version > 1) {
      before = await this.coreDocs.viewVersion(scope, place.path, version - 1)
    }
    return { version, before, after }
  }

  /** Makes an earlier version the current one (as a new version). Brings back a deleted document. */
  async restore(userId: string, place: MemoryPlace, version: number): Promise<void> {
    await this.coreDocs.restore(await this.scopeFor(userId, place), place.path, version)
  }

  /** Takes `text` out of the document and every version of it. */
  async redact(userId: string, place: MemoryPlace, text: string): Promise<void> {
    await this.coreDocs.redact(await this.scopeFor(userId, place), place.path, text, BY_YOU)
  }

  /**
   * The scope a document is reached with. An agent's own document needs that
   * agent, and it has to be yours; a shared one needs no agent.
   */
  private async scopeFor(userId: string, place: MemoryPlace): Promise<Scope> {
    const isPrivate = place.path.startsWith(PRIVATE_ROOT)
    if (isPrivate && place.agentId === undefined) {
      throw new InvalidRequestError(`Say whose ${place.path} it is: it's one agent's own`)
    }
    if (place.agentId === undefined) {
      return { userId, agentId: "" }
    }
    await this.agents.checkOwnership(userId, place.agentId)
    return { userId, agentId: place.agentId }
  }

  /** Your agents' names, by id. */
  private async agentNames(userId: string): Promise<Map<string, string>> {
    const names = new Map<string, string>()
    for (const agent of await this.agents.list(userId)) {
      names.set(agent.id, agent.name)
    }
    return names
  }

  private async toChange(
    userId: string,
    version: DocumentVersion,
    names: Map<string, string>,
  ): Promise<MemoryChange> {
    let agentName: string | null = null
    if (version.agentId !== null) {
      agentName = names.get(version.agentId) ?? null
    }

    return {
      version: version.version,
      operation: version.operation,
      path: version.path,
      agentId: version.agentId,
      agentName,
      chatId: await this.chatOf(userId, version.runId),
      reason: version.reason,
      added: version.added,
      removed: version.removed,
      createdAt: version.createdAt,
    }
  }

  /** The chat a run was in. Null for your own edits, or once the chat is deleted (its runs go with it). */
  private async chatOf(userId: string, runId: string | null): Promise<string | null> {
    if (runId === null) {
      return null
    }
    try {
      return (await this.runs.get(userId, runId)).chatId
    } catch (error) {
      if (error instanceof NotFoundError) {
        return null
      }
      throw error
    }
  }
}

function agentIdOf(place: MemoryPlace): string | null {
  if (place.path.startsWith(PRIVATE_ROOT) && place.agentId !== undefined) {
    return place.agentId
  }
  return null
}
