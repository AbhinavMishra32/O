/**
 * O's memory system. Swap point #3.
 *
 * Imports only @app/db (its tables and the database type); never O's core,
 * pi or anything HTTP. What it needs from the app using it comes through two
 * interfaces the app implements: Journal (what was said) and MemoryModel (an
 * LLM to think with). That's what lets it be replaced by another memory
 * system, or released as its own repo.
 *
 *   part.ts              the contract: MemoryPart and what it trades in
 *   memory.ts            Memory: the parts that are on, recall across them
 *   assemble.ts          combining parts' answers within a token budget
 *   format.ts            how memory reads in a prompt
 *   journal.ts           Journal: what the app provides (Phase 11)
 *   model.ts             MemoryModel: what the app provides (Phase 11)
 *   parts/core-docs.ts   core documents: USER.md and friends
 *
 * The full design: docs/memory-architecture.md, docs/phase-4-memory.md.
 */
export { assemble, estimateTokens } from "./assemble.ts"
export { formatFound, formatPinned } from "./format.ts"
export type { Journal, JournalSearch } from "./journal.ts"
export { Memory, type MemoryParts, type Recalled } from "./memory.ts"
export type { MemoryModel, MemoryModelRequest } from "./model.ts"
export type {
  ForgetTarget,
  JournalEntry,
  MemoryItem,
  MemoryKind,
  MemoryPart,
  RecallQuery,
  Scope,
} from "./part.ts"
export {
  CoreDocsPart,
  type DocumentContent,
  type DocumentSummary,
  type DocumentVersion,
} from "./parts/core-docs.ts"
