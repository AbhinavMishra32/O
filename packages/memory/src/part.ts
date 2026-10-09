/**
 * The memory contract: what one kind of memory looks like.
 *
 * O's memory is a set of parts. Each part is one kind of memory:
 *
 *   core documents   USER.md, GOALS.md… the agent writes them itself   Phase 4
 *   conversation     search over everything you've said                Phase 11
 *   episodes         what happened, as summaries across chats          Phase 11
 *   graph            facts with a start and an end (Graphiti)          Phase 11
 *   lessons          what worked and what didn't                       Phase 11
 *
 * Someone else's memory system (mem0, past.dev) is a part too, behind a thin
 * adapter. So "documents only", "everything", "mem0 instead of ours" or "no
 * memory" is just which parts are switched on.
 *
 * Only core documents are built in Phase 4, but this contract is complete:
 * fields nobody fills yet (asOf, validFrom, sourceEventIds, absorb…) are
 * here so Phase 11's parts fit without changing it.
 *
 * Uses:    nothing
 * Used by: every part, memory.ts, assemble.ts, format.ts, journal.ts
 * Built:   4.0
 */

/** Whose memory, and which of their agents is asking. */
export interface Scope {
  userId: string
  agentId: string
}

/**
 * One message from the journal (O's event table), as parts that learn from
 * chats see it. Phase 11.
 */
export interface JournalEntry {
  /** The event's id. Only goes up, so "everything after 41" is the next batch. */
  id: number
  agentId: string
  chatId: string
  runId: string
  role: "user" | "assistant" | "tool"
  text: string
  at: Date
}

export interface RecallQuery {
  /** What to recall for: usually your latest message. */
  text: string
  /** How much memory may go into the turn, in tokens. */
  tokenBudget: number
  /** Leave this chat out: it's already in the agent's context. */
  excludeChatId?: string
  /** "What was true then?" Parts that keep time answer for this date. */
  asOf?: Date
}

export type MemoryKind =
  | "document"
  | "message"
  | "fact"
  | "preference"
  | "inference"
  | "goal"
  | "episode"
  | "lesson"

/** One thing remembered, with where it came from. */
export interface MemoryItem {
  /** Unique within its part: a document path, an event id, an episode id. */
  id: string
  /** Which part it came from. */
  part: string
  kind: MemoryKind
  text: string
  /** Always in the context (core documents), before anything found. */
  pinned?: boolean
  occurredAt?: Date
  /** When a fact started and stopped being true. `null` = still true. */
  validFrom?: Date
  validTo?: Date | null
  /** For inferences: how sure, from 0 to 1. */
  confidence?: number
  /** The journal events it came from. Empty for what you or the agent wrote directly. */
  sourceEventIds: number[]
}

/** What to forget: everything in the scope, one item, or whatever came from these events. */
export type ForgetTarget = { everything: true } | { itemId: string } | { sourceEventIds: number[] }

/** One kind of memory. Ours, or someone else's behind an adapter. */
export interface MemoryPart {
  name: string

  /**
   * Fold new journal entries in (Phase 11). Called oldest first, and at
   * least once per entry: after a crash an entry can come again, so parts
   * key what they store by event id.
   */
  absorb?(userId: string, entries: JournalEntry[]): Promise<void>

  /** What this part knows that's relevant, best first. */
  recall(scope: Scope, query: RecallQuery): Promise<MemoryItem[]>

  /** Delete, including everything derived from it. */
  forget(scope: Scope, target: ForgetTarget): Promise<void>

  /** Tidy up in the background: merge, flag what's stale (Dreaming, Phase 11). */
  consolidate?(userId: string): Promise<void>
}
