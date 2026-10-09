/**
 * The journal: where memory reads what was said.
 *
 * In O the journal is the `event` table that already records every chat
 * (Phase 3). Memory doesn't import O's tables; it asks through this
 * interface, and O implements it (EventJournal, Phase 11). Another app using
 * this memory would implement it over its own messages.
 *
 * Declared now so the contract is complete; nothing calls it in Phase 4.
 *
 * Uses:    part.ts (JournalEntry)
 * Used by: the worker and the conversation part (Phase 11)
 * Built:   4.0 (the interface) · O's implementation in Phase 11
 */
import type { JournalEntry } from "./part.ts"

export interface JournalSearch {
  text: string
  limit: number
  /** Leave this chat out: it's already in the agent's context. */
  excludeChatId?: string
}

export interface Journal {
  /** The user's messages after `lastId`, oldest first, at most `limit`. */
  after(userId: string, lastId: number, limit: number): JournalEntry[]

  /** Full-text search over the user's messages, best match first. */
  search(userId: string, search: JournalSearch): JournalEntry[]
}
