/**
 * Combines what every part recalled into what goes into the turn.
 *
 *   1. pinned items first (core documents), in the order they came, as
 *      long as they fit
 *   2. the rest fused by rank: each part's list is best first, and an item
 *      near the top of any list comes early (reciprocal rank fusion). Parts
 *      score in different ways (search rank, graph distance, recency), so
 *      positions are compared, not scores.
 *   3. duplicates dropped: the same text, or the same source events
 *   4. stop at the token budget
 *
 * In Phase 4 only core documents answer, so this is mostly steps 1 and 4.
 * Phase 11's parts go through the same steps.
 *
 * Uses:    part.ts (MemoryItem), memory.ts (Recalled)
 * Used by: memory.ts (recall)
 * Built:   4.4
 */
import type { Recalled } from "./memory.ts"
import type { MemoryItem } from "./part.ts"

/** Reciprocal rank fusion's usual constant: how much the very top of a list counts over the rest. */
const RANK_CONSTANT = 60

/** Each part's best-first list in, one budgeted answer out. */
export function assemble(lists: MemoryItem[][], tokenBudget: number): Recalled {
  const pinned: MemoryItem[] = []
  const found: MemoryItem[] = []
  let usedTokens = 0

  // 1. Pinned first. One that doesn't fit is skipped; smaller ones after it can still go in.
  for (const list of lists) {
    for (const item of list) {
      if (!item.pinned) {
        continue
      }
      const tokens = estimateTokens(item.text)
      if (usedTokens + tokens <= tokenBudget) {
        pinned.push(item)
        usedTokens += tokens
      }
    }
  }

  // 2–4. The rest, best first across parts, without duplicates, within the budget.
  const texts = new Set<string>()
  const sources = new Set<string>()
  for (const item of fuseByRank(lists)) {
    const text = item.text.trim()
    const source = item.sourceEventIds.join(",")
    if (texts.has(text) || (source !== "" && sources.has(source))) {
      continue
    }
    const tokens = estimateTokens(item.text)
    if (usedTokens + tokens > tokenBudget) {
      continue
    }
    found.push(item)
    usedTokens += tokens
    texts.add(text)
    if (source !== "") {
      sources.add(source)
    }
  }

  return { pinned, listed: [], found, usedTokens }
}

/** About 4 characters per token. Close enough for a budget. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

/** The unpinned items of every list, best first overall: 1 / (60 + rank) from each list they're in, added up. */
function fuseByRank(lists: MemoryItem[][]): MemoryItem[] {
  const scores = new Map<string, { item: MemoryItem; score: number }>()

  for (const list of lists) {
    let rank = 0
    for (const item of list) {
      if (item.pinned) {
        continue
      }
      rank++
      const key = `${item.part}:${item.id}`
      const scored = scores.get(key) ?? { item, score: 0 }
      scored.score += 1 / (RANK_CONSTANT + rank)
      scores.set(key, scored)
    }
  }

  const ranked = [...scores.values()]
  ranked.sort((a, b) => b.score - a.score)
  return ranked.map((scored) => scored.item)
}
