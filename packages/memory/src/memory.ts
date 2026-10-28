/**
 * Memory: the parts that are switched on, and recall across them.
 *
 *   const memory = new Memory({ coreDocs })
 *   const recalled = await memory.recall({ userId, agentId }, { text, tokenBudget })
 *   recalled.pinned   the core documents, for the system prompt
 *   recalled.listed   documents the agent can read but that aren't in it
 *   recalled.found    what else is relevant, for this turn (Phase 11)
 *
 * recall() asks every part at once, then assemble() combines their answers:
 * pinned first, then the rest by rank, without duplicates, within the budget.
 *
 * Leave a part out and it's off; nothing else changes. Phase 4 has one part
 * (core documents); Phase 11 adds the rest through `more`.
 *
 * Uses:    part.ts, assemble.ts, parts/core-docs.ts
 * Used by: O's core: create-memory.ts (makes it), the runner (recall before
 *          each turn), the memory tool and the Memory page (coreDocs)
 * Built:   4.4
 */
import { assemble } from "./assemble.ts"
import type { ForgetTarget, MemoryItem, MemoryPart, RecallQuery, Scope } from "./part.ts"
import type { CoreDocsPart } from "./parts/core-docs.ts"

/** Each part is optional: leave one out and it's off. */
export interface MemoryParts {
  coreDocs?: CoreDocsPart
  /** Phase 11: conversation, episodes, graph, lessons, and other memory systems (mem0, past.dev). */
  more?: MemoryPart[]
}

/** What recall hands to the turn. */
export interface Recalled {
  /** Always in the context: the core documents, as many as fit. */
  pinned: MemoryItem[]
  /**
   * Documents the agent can read but that aren't in the context: PEOPLE/,
   * its other notes, and anything that didn't fit. By path, for it to view.
   */
  listed: string[]
  /** Found for this turn, best first, within the budget. Empty until Phase 11. */
  found: MemoryItem[]
  usedTokens: number
}

export class Memory {
  /** Reached directly by the memory tool and the Memory page. */
  readonly coreDocs?: CoreDocsPart

  private more: MemoryPart[]

  constructor(parts: MemoryParts) {
    this.coreDocs = parts.coreDocs
    this.more = parts.more ?? []
  }

  /** Every part that's on, in a fixed order: core documents first. */
  all(): MemoryPart[] {
    const parts: MemoryPart[] = []
    if (this.coreDocs) {
      parts.push(this.coreDocs)
    }
    for (const part of this.more) {
      parts.push(part)
    }
    return parts
  }

  /** Asks every part at once, then assemble() combines them. */
  async recall(scope: Scope, query: RecallQuery): Promise<Recalled> {
    const asking: Promise<MemoryItem[]>[] = []
    for (const part of this.all()) {
      asking.push(part.recall(scope, query))
    }
    const lists = await Promise.all(asking)

    const recalled = assemble(lists, query.tokenBudget)

    // Every other document the agent can read, by path.
    if (this.coreDocs) {
      const inContext = new Set<string>()
      for (const item of recalled.pinned) {
        inContext.add(item.id)
      }
      for (const document of await this.coreDocs.list(scope)) {
        if (!inContext.has(document.path)) {
          recalled.listed.push(document.path)
        }
      }
    }
    return recalled
  }

  /** Every part forgets. */
  async forget(scope: Scope, target: ForgetTarget): Promise<void> {
    for (const part of this.all()) {
      await part.forget(scope, target)
    }
  }
}
