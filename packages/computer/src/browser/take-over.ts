/**
 * Your hands on the agent's browser: what you do on its live view (a drag, a click, typing) played on the
 * page, for a sign-in or a check (a puzzle, "verify it's you") only a person can do.
 *
 *   const player = new Player()
 *   player.play(page, events)   played after the batches before it, on your own clock
 *
 * Every event is played at the moment it was made, shifted by a fixed delay (the first event's). A drag keeps its
 * pace, since a puzzle judges how the pointer moves. When playing falls behind (a slow line, a fast mouse), the late
 * events go at once until it is back on time, and a plain move (no button held) that another move already follows is
 * skipped: the pointer ends up in the same place. So the delay never grows.
 *
 * Uses:    playwright-core (Page: mouse, keyboard), @app/protocol (BrowserInput)
 * Used by: browser/sessions.ts (input)
 */
import type { BrowserInput } from "@app/protocol"
import type { Page } from "playwright-core"

/** The most of one batch played: more is someone flooding it. */
export const MAX_EVENTS = 400

/** The longest text typed at once (a pasted password or code fits). */
const MAX_TEXT = 500

/** Nothing played for this long: you paused, and the next event starts the clock again. */
const IDLE_MS = 1_000

/** The longest one event waits for its moment. */
const MAX_WAIT_MS = 250

/** Later than this, a move that another move follows is skipped. */
const BEHIND_MS = 30

/** The keys pressed as keys (text comes as text). */
const KEYS = new Set([
  "Enter",
  "Backspace",
  "Delete",
  "Tab",
  "Escape",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ControlOrMeta+a",
])

/** One chat's take-over: its batches played in order, on one clock. */
export class Player {
  private queue: Promise<void> = Promise.resolve()
  /** A time here and your time it stands for. */
  private clock: { at: number; t: number } | null = null
  private lastAt = 0
  private lastT = 0
  private pressed = false

  /** Plays the batch after the ones before it; settles when it has been played. */
  play(page: Page | (() => Promise<Page>), events: readonly BrowserInput[]): Promise<void> {
    const done = this.queue.then(async () => {
      const target = typeof page === "function" ? await page() : page
      await this.playAll(target, events.slice(0, MAX_EVENTS))
    })
    this.queue = done.catch(() => {})
    return done
  }

  /** Settles once everything queued so far has been played. */
  idle(): Promise<void> {
    return this.queue
  }

  private async playAll(page: Page, events: readonly BrowserInput[]): Promise<void> {
    for (const [index, event] of events.entries()) {
      const now = Date.now()
      if (this.clock === null || now - this.lastAt > IDLE_MS || event.t < this.lastT) {
        this.clock = { at: now, t: event.t }
      }
      const wait = this.clock.at + (event.t - this.clock.t) - now
      this.lastT = event.t
      if (wait >= 1) {
        await sleep(Math.min(wait, MAX_WAIT_MS))
      } else if (
        wait < -BEHIND_MS &&
        event.type === "move" &&
        !this.pressed &&
        events[index + 1]?.type === "move"
      ) {
        continue
      }
      await this.playOne(page, event)
      this.lastAt = Date.now()
    }
  }

  private async playOne(page: Page, event: BrowserInput): Promise<void> {
    switch (event.type) {
      case "move":
        await page.mouse.move(event.x, event.y)
        return
      case "down":
        await page.mouse.move(event.x, event.y)
        await page.mouse.down()
        this.pressed = true
        return
      case "up":
        await page.mouse.move(event.x, event.y)
        await page.mouse.up()
        this.pressed = false
        return
      case "wheel":
        await page.mouse.move(event.x, event.y)
        await page.mouse.wheel(event.dx, event.dy)
        return
      case "key":
        if (KEYS.has(event.key)) await page.keyboard.press(event.key)
        return
      case "text":
        await page.keyboard.type(event.text.slice(0, MAX_TEXT))
        return
    }
  }
}

/** One batch on its own clock (a fresh Player). */
export function play(page: Page, events: readonly BrowserInput[]): Promise<void> {
  return new Player().play(page, events)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
