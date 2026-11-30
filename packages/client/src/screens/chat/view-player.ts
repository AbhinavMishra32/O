/**
 * Plays a live browser's events at a pace a person can follow.
 *
 *   const player = new ViewPlayer((event) => show(event))
 *   player.add(event)      as each arrives
 *   player.stop()
 *
 * An agent fills in a field and presses Enter within a blink. Shown as they
 * come, the typing would never be seen, and the next page would be there
 * before the cursor had moved. So events are shown in order: after each thing
 * the pointer does, the rest waits as long as that takes to watch, pictures
 * included, so a picture never shows a result before its cause.
 *
 * It never falls far behind: once an event has waited MAX_LAG_MS, the pointer
 * hurries until it has caught up. Of pictures waiting in a row, only a tab's
 * newest is shown.
 *
 * Used by: use-browser-view.ts
 * Built:   5.7
 */
import type { BrowserPointer, BrowserViewEvent } from "@app/protocol"

export const MAX_LAG_MS = 2_500
const HURRY_MS = 120

export class ViewPlayer {
  private show: (event: BrowserViewEvent) => void
  private waiting: { event: BrowserViewEvent; since: number }[] = []
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(show: (event: BrowserViewEvent) => void) {
    this.show = show
  }

  add(event: BrowserViewEvent): void {
    const last = this.waiting.at(-1)?.event
    if (event.type === "frame" && last?.type === "frame" && last.tab === event.tab) {
      this.waiting.pop()
    }
    this.waiting.push({ event, since: Date.now() })
    if (this.timer === null) {
      this.play()
    }
  }

  stop(): void {
    this.waiting = []
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  /** Shows what's waiting, up to and including the next thing the pointer does. */
  private play(): void {
    this.timer = null
    let next = this.waiting.shift()
    while (next !== undefined) {
      this.show(next.event)
      if (next.event.type === "pointer") {
        const late = Date.now() - next.since > MAX_LAG_MS
        this.timer = setTimeout(() => this.play(), late ? HURRY_MS : watchMs(next.event))
        return
      }
      next = this.waiting.shift()
    }
  }
}

/** How long a thing takes to watch: the glide there (AgentCursor.tsx), and what it does. */
export function watchMs(event: BrowserPointer): number {
  switch (event.kind) {
    case "click":
    case "dblclick":
      return 750
    case "type":
      return 500 + typingMs(event.label ?? "")
    case "press":
      return 450
    default:
      return 350
  }
}

/** How long typed text takes to appear: quick for a word, never more than a second and a half. */
export function typingMs(text: string): number {
  return Math.min(1_500, 40 * text.length)
}
