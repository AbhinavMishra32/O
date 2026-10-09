/**
 * Memory: the parts that are switched on, and recall across them.
 *
 *   const memory = new Memory({ coreDocs })
 *   const recalled = await memory.recall({ userId, agentId }, { text, tokenBudget })
 *   recalled.pinned   the core documents, for the system prompt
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
  /** Always in the context: the core documents. */
  pinned: MemoryItem[]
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
    throw new Error("not built yet: 4.4")
  }

  /** Asks every part at once, then assemble() combines them. */
  async recall(_scope: Scope, _query: RecallQuery): Promise<Recalled> {
    throw new Error("not built yet: 4.4")
  }

  /** Every part forgets. */
  async forget(_scope: Scope, _target: ForgetTarget): Promise<void> {
    throw new Error("not built yet: 4.4")
  }
}
