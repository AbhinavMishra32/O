/**
 * The live view, on a real Chromium: frames come as the page changes, follow
 * the agent to a new tab, and stop when the viewer leaves.
 *
 * Needs Playwright's Chromium on this machine
 * (node_modules/.bin/playwright-core install chromium); skipped without it.
 */
import { existsSync } from "node:fs"
import type { BrowserCookie, BrowserFrame } from "@app/protocol"
import { chromium } from "playwright-core"
import { afterAll, describe, expect, it } from "vitest"
import type { HandlerCall } from "../src/handler.ts"
import { browserHandlers } from "../src/handlers/browser.ts"
import type { CookieStore } from "../src/server-cookies.ts"

const hasChromium = existsSync(chromium.executablePath())

const noCookies: CookieStore = {
  load: async (): Promise<BrowserCookie[]> => [],
  save: () => {},
}

/** A page with a button that turns it green. */
const PAGE = `data:text/html,<body style="margin:0;background:white"><button id="b" style="width:200px;height:100px" onclick="document.body.style.background='green'">Go</button></body>`

describe.skipIf(!hasChromium)("watching an agent's browser", () => {
  const browser = browserHandlers({ cookies: noCookies })
  const stops: AbortController[] = []

  afterAll(() => {
    for (const stop of stops) {
      stop.abort()
    }
  })

  /** Starts watching; returns the frames as they come and the request's end. */
  function watch(agent: string) {
    const frames: BrowserFrame[] = []
    const stop = new AbortController()
    stops.push(stop)
    const call: HandlerCall = {
      signal: stop.signal,
      chunk: (data) => frames.push(JSON.parse(data)),
      unsentBytes: () => 0,
    }
    const ended = browser["browser.view"]({ agent }, call)
    // It only ends with an error ("cancelled"); keep that from being unhandled.
    ended.catch(() => {})
    return { frames, stop, ended }
  }

  const quiet: HandlerCall = { signal: new AbortController().signal, chunk: () => {}, unsentBytes: () => 0 }

  it("sends frames as the page changes, then stops when the viewer leaves", async () => {
    await browser["browser.act"]({ agent: "a", action: { type: "navigate", url: PAGE } }, quiet)

    const viewer = watch("a")
    await expect.poll(() => viewer.frames.length, { timeout: 5000 }).toBeGreaterThan(0)
    const first = viewer.frames[0]
    expect(first?.url).toContain("data:text/html")
    expect(first?.width).toBe(1280)
    expect(first?.jpeg.length).toBeGreaterThan(100)

    const before = viewer.frames.length
    await browser["browser.act"]({ agent: "a", action: { type: "click", x: 100, y: 50 } }, quiet)
    await expect.poll(() => viewer.frames.length, { timeout: 5000 }).toBeGreaterThan(before)

    viewer.stop.abort()
    await expect(viewer.ended).rejects.toMatchObject({ code: "cancelled" })
  }, 30_000)

  it("follows the agent to a new tab", async () => {
    await browser["browser.act"]({ agent: "b", action: { type: "navigate", url: PAGE } }, quiet)
    const viewer = watch("b")
    await expect.poll(() => viewer.frames.length, { timeout: 5000 }).toBeGreaterThan(0)

    await browser["browser.act"](
      { agent: "b", action: { type: "new_tab", url: "data:text/html,<h1>second tab</h1>" } },
      quiet,
    )
    await expect.poll(() => viewer.frames.at(-1)?.url ?? "", { timeout: 5000 }).toContain("second")
  }, 30_000)

  it("shows a second viewer the page at once, even when it isn't changing", async () => {
    await browser["browser.act"]({ agent: "c", action: { type: "navigate", url: PAGE } }, quiet)
    const first = watch("c")
    await expect.poll(() => first.frames.length, { timeout: 5000 }).toBeGreaterThan(0)

    const second = watch("c")
    expect(second.frames.length).toBe(1)
  }, 30_000)

  it("on a backed-up line, waits and then sends only the newest frame", async () => {
    await browser["browser.act"]({ agent: "d", action: { type: "navigate", url: PAGE } }, quiet)

    let unsent = 1_000_000
    const frames: BrowserFrame[] = []
    const stop = new AbortController()
    stops.push(stop)
    browser["browser.view"](
      { agent: "d" },
      { signal: stop.signal, chunk: (data) => frames.push(JSON.parse(data)), unsentBytes: () => unsent },
    ).catch(() => {})

    // The page changes while nothing can go out.
    await browser["browser.act"]({ agent: "d", action: { type: "click", x: 100, y: 50 } }, quiet)
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(frames).toEqual([])

    unsent = 0
    await expect.poll(() => frames.length, { timeout: 5000 }).toBe(1)
  }, 30_000)
})
