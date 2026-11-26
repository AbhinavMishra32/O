/**
 * The agent's pointer, told to whoever is watching its tab: where it's about to click, type or scroll, for the
 * live view to draw a cursor (handlers/browser.ts sends it as a BrowserPointer). Nothing is drawn in the page, so
 * the agent's own screenshots and snapshots never show it.
 *
 *   const stop = watchPointer(tab, (note) => …)   while someone watches the tab
 *   if (pointerWatched(tab)) notePointer(tab, { kind: "click", x, y, label: "Sign in" })
 *
 * Only told while someone watches: an agent nobody watches does no extra work to find where it points.
 *
 * Uses:    browserheap (Tab)
 * Used by: browser/agent-page.ts (notes), handlers/browser.ts (watches)
 */
import type { BrowserPointer } from "@app/protocol"
import type { Tab } from "browserheap"

export type PointerNote = Omit<BrowserPointer, "type" | "tab">

const watchers = new WeakMap<Tab, Set<(note: PointerNote) => void>>()

/** Hears the tab's pointer until the returned function is called. */
export function watchPointer(tab: Tab, listener: (note: PointerNote) => void): () => void {
  let set = watchers.get(tab)
  if (set === undefined) {
    set = new Set()
    watchers.set(tab, set)
  }
  set.add(listener)
  return () => {
    set.delete(listener)
  }
}

export function pointerWatched(tab: Tab): boolean {
  return (watchers.get(tab)?.size ?? 0) > 0
}

export function notePointer(tab: Tab, note: PointerNote): void {
  for (const listener of watchers.get(tab) ?? []) {
    try {
      listener(note)
    } catch {
      // A viewer that went away: the others still hear it.
    }
  }
}
