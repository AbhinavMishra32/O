/**
 * A document's history is its changes, not copies of it. A create keeps the
 * document as it was created; every later change keeps only the lines added
 * and removed, as a unified diff (jsdiff's patch format):
 *
 *   v1  create  content  "## Preferences\n- Short answers."
 *   v2  edit    patch    @@ -1,2 +1,3 @@
 *                         ## Preferences
 *                         - Short answers.
 *                        +- No emoji.
 *
 * Any version's text is its changes replayed, from the latest create:
 *
 *   textAt([v1, v2])  →  "## Preferences\n- Short answers.\n- No emoji."
 *
 * Uses:    diff (jsdiff)
 * Used by: parts/core-docs.ts
 * Built:   4.3
 */
import { applyPatch, createPatch } from "diff"

/** The part of a version row that says how the text changed. */
export interface TextChange {
  version: number
  /** create only: the whole text. */
  content: string | null
  /** edit, delete, restore: the lines added and removed. Null when the text didn't change (rename, redact). */
  patch: string | null
}

/** The change from `before` to `after`, as a unified diff. */
export function diffOf(before: string, after: string): string {
  return createPatch("document", before, after)
}

/** The text after these changes, applied oldest first. */
export function textAt(changes: TextChange[]): string {
  let text = ""
  for (const change of changes) {
    text = textAfter(text, change)
  }
  return text
}

/** The text after one more change. */
export function textAfter(text: string, change: TextChange): string {
  if (change.content !== null) {
    return change.content
  }
  if (change.patch === null) {
    return text
  }

  const changed = applyPatch(text, change.patch)
  if (changed === false) {
    // Only possible if the history was edited by hand.
    throw new Error(`Version ${change.version}'s change doesn't apply to the version before it`)
  }
  return changed
}
