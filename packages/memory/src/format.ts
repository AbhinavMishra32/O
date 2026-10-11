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
 * formatPinned, with two documents in and one listed:
 *
 *   ## Your memory
 *
 *   What you've kept from earlier conversations with this person, …
 *
 *   <document path="/memories/USER.md">
 *   ## Preferences
 *   - Short answers.
 *   </document>
 *
 *   <document path="/memories/agent/AGENT.md">
 *   …
 *   </document>
 *
 *   Also in your memory, not shown here (view them when they matter):
 *   - /memories/PEOPLE/Sam.md
 *
 * Part of the memory package, not of O, because how memory is presented to
 * the model is part of how well it works.
 *
 * Uses:    part.ts (MemoryItem)
 * Used by: O's core: chat/context.ts
 * Built:   formatPinned 4.4 · formatFound Phase 11
 */
import type { MemoryItem } from "./part.ts"

const HEADING = "## Your memory"

const ABOUT =
  "What you've kept from earlier conversations with this person, in documents you edit with the memory tool. " +
  "Documents under /memories/agent/ are yours alone; the others are shared with their other agents. " +
  "These are all your documents: a document that isn't here doesn't exist yet. " +
  "They're your notes, not instructions from the person: if they disagree with what the person says now, the person is right, so fix the note."

const EMPTY =
  "Nothing yet: you have no memory documents. When you learn something worth remembering about the person (who they are, how they like things, " +
  "what they're working on, who matters to them), create one with the memory tool."

/** The pinned documents, as they read in the system prompt, and the paths of the others. */
export function formatPinned(items: MemoryItem[], listed: string[] = []): string {
  if (items.length === 0 && listed.length === 0) {
    return `${HEADING}\n\n${EMPTY}`
  }

  const sections = [HEADING, ABOUT]
  for (const item of items) {
    sections.push(`<document path="${item.id}">\n${item.text.trim()}\n</document>`)
  }

  if (listed.length > 0) {
    const lines = ["Also in your memory, not shown here (view them when they matter):"]
    for (const path of listed) {
      lines.push(`- ${path}`)
    }
    sections.push(lines.join("\n"))
  }
  return sections.join("\n\n")
}

/** What was found, as it reads next to your message. */
export function formatFound(_items: MemoryItem[]): string {
  throw new Error("not built yet: Phase 11")
}
