/**
 * Which memory parts are on.
 *
 *   createMemory(db, { parts: ["coreDocs"] })
 *
 * This is the one place that decides what O's memory is made of. Phase 4 has
 * one part, core documents; Phase 11 adds conversation search, episodes, the
 * graph, lessons, and other memory systems (mem0, past.dev), each a name in
 * this list. Turning one off is removing its name; the agent, the runner and
 * the tools don't change. The eval harness uses this to compare
 * configurations (none, documents only, everything…).
 *
 * Uses:    @app/memory (Memory, CoreDocsPart), @app/db
 * Used by: index.ts (createCore)
 * Built:   4.4
 */
import type { DB } from "@app/db"
import { CoreDocsPart, Memory, type MemoryParts } from "@app/memory"

/** The parts O knows how to make. Phase 11 adds more names here. */
export type MemoryPartName = "coreDocs"

export interface MemoryConfig {
  /** The parts that are on. An empty list is "no memory". */
  parts: MemoryPartName[]
}

/** What O runs with unless told otherwise: every part that's built. */
export const DEFAULT_MEMORY_CONFIG: MemoryConfig = { parts: ["coreDocs"] }

export function createMemory(db: DB, config: MemoryConfig): Memory {
  const parts: MemoryParts = {}
  if (config.parts.includes("coreDocs")) {
    parts.coreDocs = new CoreDocsPart(db)
  }
  return new Memory(parts)
}
