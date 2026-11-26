/**
 * Notices a page shows for a moment: a toast ("Sorry, we could not find your account"), an alert, a status line.
 * They're gone before the agent's next snapshot, so the page keeps the last few, and the snapshot says them once.
 *
 *   watchNotices()     run in the page (every document of the browser, sessions.ts; and with page-world, so a page
 *                      open before it still gets it): watches the page's alert, status and live regions
 *   takeNotices(page)  the main frame's notices since the last time, oldest first; then forgotten
 *
 * A notice is the text of what's added to (or changes inside) an element with aria-live (not "off"), or role
 * alert, alertdialog or status: what a screen reader would announce. The same text twice in a row is said once;
 * the newest 10 are kept, each cut at 300 characters. A page asking to print (window.print) is a notice too, and
 * opens no dialog: the browser's own print dialog can't be closed, and it hangs every command after it.
 *
 * watchNotices is one self-contained function: it's sent to the page as source text, so it can't use anything
 * from outside itself.
 *
 * Uses:    playwright-core (Page)
 * Used by: browser/sessions.ts (the init script), browser/snapshot.ts (ensureWorld, snapshot)
 */
import type { Page } from "playwright-core"

export function watchNotices(): void {
  const g = globalThis as unknown as { __notices?: { take(): string[] } }
  if (g.__notices !== undefined || typeof MutationObserver === "undefined") return
  const kept: string[] = []
  // A print button opens the browser's own print dialog, which nothing can close: every command after it hangs and
  // the computer is lost for the chat. Asked here, it's said instead, as a notice.
  if (typeof window !== "undefined") {
    window.print = () => {
      kept.push("The page asked to print. No print dialog opens here: save it as a PDF instead (page.pdf()).")
      if (kept.length > 10) kept.shift()
    }
  }
  const live = '[aria-live]:not([aria-live="off"]),[role="alert"],[role="alertdialog"],[role="status"]'
  const note = (element: Element | null) => {
    if (element === null) return
    const text = (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 300)
    if (text === "" || kept[kept.length - 1] === text) return
    kept.push(text)
    if (kept.length > 10) kept.shift()
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target.nodeType === 1 ? (record.target as Element) : record.target.parentElement
      if (record.type === "characterData") {
        if (target?.closest(live)) note(target)
        continue
      }
      const inRegion = (target?.closest(live) ?? null) !== null
      for (const node of record.addedNodes) {
        const element = node.nodeType === 1 ? (node as Element) : node.parentElement
        if (element === null) continue
        if (inRegion || element.matches(live)) note(element)
        else for (const region of element.querySelectorAll(live)) note(region)
      }
    }
  })
  observer.observe(document, { childList: true, subtree: true, characterData: true })
  g.__notices = { take: () => kept.splice(0) }
}

/** The page's notices since the last look, oldest first; none if the page can't say. */
export async function takeNotices(page: Page): Promise<string[]> {
  return page
    .mainFrame()
    .evaluate(() => (globalThis as unknown as { __notices?: { take(): string[] } }).__notices?.take() ?? [])
    .catch(() => [])
}

export const NOTICES_SOURCE = `(${watchNotices.toString()})()`
