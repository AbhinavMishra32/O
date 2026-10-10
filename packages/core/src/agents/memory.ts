/**
 * An agent's own memory documents, by name: what the agent page's Memory
 * card shows (2.7), until the Memory page replaces it (4.5).
 *
 * Since 4.3 they're core documents (@app/memory): "user.md" here is
 * /memories/agent/user.md there, private to this agent, and every write is a
 * version by you. Documents shared by all your agents (/memories/USER.md…)
 * aren't shown here; the Memory page shows everything.
 *
 * Uses:    @app/memory (CoreDocsPart), agents/service.ts (ownership)
 * Used by: the server's memory routes
 * Built:   2.7 · on core documents 4.3
 */
import { BY_YOU, type CoreDocsPart, MAX_DOCUMENT_BYTES, PRIVATE_ROOT } from "@app/memory"
import { InvalidRequestError } from "../errors.ts"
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
export const MAX_MEMORY_BYTES = MAX_DOCUMENT_BYTES

/** Like a file name: "user.md", "project-notes.md". Starts with a letter or digit, at most 100 characters. */
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

export class MemoryService {
  private coreDocs: CoreDocsPart
  private agents: AgentService

  constructor(coreDocs: CoreDocsPart, agents: AgentService) {
    this.coreDocs = coreDocs
    this.agents = agents
  }

  list(userId: string, agentId: string): MemorySummary[] {
    this.agents.checkOwnership(userId, agentId)

    const documents: MemorySummary[] = []
    for (const document of this.coreDocs.list({ userId, agentId })) {
      if (document.shared) {
        continue
      }
      documents.push({
        name: document.path.slice(PRIVATE_ROOT.length),
        bytes: document.bytes,
        updatedAt: document.updatedAt,
      })
    }
    return documents
  }

  read(userId: string, agentId: string, name: string): MemoryDocument {
    this.agents.checkOwnership(userId, agentId)

    const document = this.coreDocs.view({ userId, agentId }, PRIVATE_ROOT + name)
    return { name, content: document.content, updatedAt: document.updatedAt }
  }

  /** Creates the document, or replaces its content if it exists. */
  write(userId: string, agentId: string, name: string, content: string) {
    this.agents.checkOwnership(userId, agentId)
    checkName(name)

    const scope = { userId, agentId }
    const path = PRIVATE_ROOT + name
    const existing = this.coreDocs.list(scope).find((document) => document.path === path)
    if (existing) {
      this.coreDocs.replace(scope, path, content, existing.version)
      return
    }
    this.coreDocs.create(scope, path, content, BY_YOU)
  }

  remove(userId: string, agentId: string, name: string) {
    this.agents.checkOwnership(userId, agentId)

    this.coreDocs.delete({ userId, agentId }, PRIVATE_ROOT + name, BY_YOU)
  }
}

function checkName(name: string) {
  if (!NAME_PATTERN.test(name)) {
    throw new InvalidRequestError(
      "Memory names can use letters, numbers, '.', '_' and '-', start with a letter or number, and be at most 100 characters",
    )
  }
}
