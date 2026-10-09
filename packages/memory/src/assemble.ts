/**
 * Combines what every part recalled into what goes into the turn.
 *
 *   1. pinned items first (core documents), as long as they fit
 *   2. the rest fused by rank: each part's list is best first, and an item
 *      near the top of any list comes early (reciprocal rank fusion). Parts
 *      score in different ways (search rank, graph distance, recency), so
 *      positions are compared, not scores.
 *   3. duplicates dropped: the same text, or the same source events
 *   4. stop at the token budget
 *
 * In Phase 4 only core documents answer, so this is mostly step 1 and 4.
 * Phase 11's parts go through the same steps.
 *
 * Uses:    part.ts (MemoryItem), memory.ts (Recalled)
 * Used by: memory.ts (recall)
 * Built:   4.4
 */
import type { Recalled } from "./memory.ts"
import type { MemoryItem } from "./part.ts"

/** Each part's best-first list in, one budgeted answer out. */
export function assemble(_lists: MemoryItem[][], _tokenBudget: number): Recalled {
  throw new Error("not built yet: 4.4")
}

/** About 4 characters per token. Close enough for a budget. */
export function estimateTokens(_text: string): number {
  throw new Error("not built yet: 4.4")
}
