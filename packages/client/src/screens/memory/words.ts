/**
 * How memory reads on the page: short names, sizes, who made a change, when.
 *
 * Uses:    lib/types.ts
 * Used by: screens/memory/*
 * Built:   4.5
 */
import type { MemoryChange, MemoryDocumentInfo, MemoryOperation } from "../../lib/types.ts"

const MEMORY_ROOT = "/memories/"
const PRIVATE_ROOT = "/memories/agent/"

/** "/memories/PEOPLE/Sam.md" → "PEOPLE/Sam.md"; "/memories/agent/AGENT.md" → "AGENT.md". */
export function shortName(path: string): string {
  if (path.startsWith(PRIVATE_ROOT)) {
    return path.slice(PRIVATE_ROOT.length)
  }
  if (path.startsWith(MEMORY_ROOT)) {
    return path.slice(MEMORY_ROOT.length)
  }
  return path
}

/** Who can see a document: "Shared with all your agents" or "Researcher's own". */
export function whoseWords(document: Pick<MemoryDocumentInfo, "agentId" | "agentName">): string {
  if (document.agentId === null) {
    return "Shared with all your agents"
  }
  return `${document.agentName ?? "A deleted agent"}'s own`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} bytes`
  }
  return `${(bytes / 1000).toFixed(1)} KB`
}

const OPERATION_WORDS: Record<MemoryOperation, string> = {
  create: "Created",
  edit: "Edited",
  delete: "Deleted",
  rename: "Moved",
  restore: "Restored",
  redact: "Redacted",
}

/** "Edited by Assistant", "Created by you", "Deleted by a deleted agent". */
export function changeWords(change: MemoryChange): string {
  let who = "you"
  if (change.agentId !== null) {
    who = change.agentName ?? "a deleted agent"
  }
  return `${OPERATION_WORDS[change.operation]} by ${who}`
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })

/** "just now", "5 minutes ago", "yesterday", "3 weeks ago". */
export function whenWords(time: number): string {
  const seconds = Math.round((time - Date.now()) / 1000)
  if (Math.abs(seconds) < 45) {
    return "just now"
  }

  const minutes = Math.round(seconds / 60)
  if (Math.abs(minutes) < 60) {
    return relative.format(minutes, "minute")
  }
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) {
    return relative.format(hours, "hour")
  }
  const days = Math.round(hours / 24)
  if (Math.abs(days) < 30) {
    return relative.format(days, "day")
  }
  return new Date(time).toLocaleDateString()
}
