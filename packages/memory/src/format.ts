/**
 * How memory reads in a prompt.
 *
 *   formatPinned   the core documents, for the system prompt. They rarely
 *                  change, so the system prompt stays the same turn after
 *                  turn and the provider can cache it.
 *
 *   formatFound    what was found for this turn (Phase 11), for a <memory>
 *                  block in front of your message. Facts and guesses are
 *                  marked apart, and every item says when it was true.
 *
 * Part of the memory package, not of O, because how memory is presented to
 * the model is part of how well it works.
 *
 * Uses:    part.ts (MemoryItem)
 * Used by: O's core: chat/context.ts
 * Built:   formatPinned 4.4 · formatFound Phase 11
 */
import type { MemoryItem } from "./part.ts"

/** The pinned documents, as they read in the system prompt. */
export function formatPinned(_items: MemoryItem[]): string {
  throw new Error("not built yet: 4.4")
}

/** What was found, as it reads next to your message. */
export function formatFound(_items: MemoryItem[]): string {
  throw new Error("not built yet: Phase 11")
}
