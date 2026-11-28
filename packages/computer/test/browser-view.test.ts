/**
 * The live view, on a real Chromium: a chat's tabs and frames of its current
 * tab, following it to a new tab, a still of the tab it left, closing a tab,
 * shared by viewers, and the newest frame winning on a slow line.
 *
 * Needs a browser on this machine (find-browser.ts); skipped without one.
 */
import type { BrowserCookie, BrowserFrame, BrowserTabsEvent, BrowserViewEvent } from "@app/protocol"
import { afterAll, describe, expect, it } from "vitest"
import { findBrowser } from "../src/browser/find-browser.ts"
import type { HandlerCall } from "../src/handler.ts"
import { browserHandlers } from "../src/handlers/browser.ts"
import type { CookieStore } from "../src/server-cookies.ts"

const found = findBrowser()

const noCookies: CookieStore = {
  load: async () => [] as BrowserCookie[],
  save: () => {},
}

/** A page with a button that turns it green. */
const PAGE = `data:text/html,<title>Green</title><body style="margin:0;background:white"><button style="width:200px;height:100px" onclick="document.body.style.background='green'">Go</button></body>`

describe.skipIf(found === null)("watching a chat's browser", () => {
  const browser = browserHandlers({ cookies: noCookies, executablePath: found?.path }).handlers
  const stops: AbortController[] = []

  afterAll(() => {
    for (const stop of stops) stop.abort()
  })

  const quiet: HandlerCall = { signal: new AbortController().signal, chunk: () => {}, unsentBytes: () => 0 }

  async function run(session: string, code: string): Promise<void> {
    const result = await browser["browser.run"]({ session, code }, quiet)
    if (result.error !== undefined) throw new Error(result.error)
  }

  /** Starts watching; returns the events as they come and the request's end. */
  function watch(session: string, unsent: () => number = () => 0) {
    const events: BrowserViewEvent[] = []
    const stop = new AbortController()
    stops.push(stop)
    const call: HandlerCall = {
      signal: stop.signal,
      chunk: (data) => events.push(JSON.parse(data)),
      unsentBytes: unsent,
    }
    const ended = browser["browser.view"]({ session }, call)
    ended.catch(() => {})
    const frames = () => events.filter((event): event is BrowserFrame => event.type === "frame")
    const tabs = () => events.filter((event): event is BrowserTabsEvent => event.type === "tabs")
    return { events, frames, tabs, stop, ended }
  }

  it("sends the tabs, then frames as the page changes, and stops when the viewer leaves", async () => {
    await run("a", `await openTab(${JSON.stringify(PAGE)})`)

    const viewer = watch("a")
    await expect.poll(() => viewer.tabs().length, { timeout: 5000 }).toBeGreaterThan(0)
    const first = viewer.tabs()[0]
    expect(first).toMatchObject({ type: "tabs", tabs: [{ title: "Green" }] })
    expect(first?.current).toBe(first?.tabs[0]?.id)
    await expect.poll(() => viewer.frames().length, { timeout: 5000 }).toBeGreaterThan(0)
    expect(viewer.frames()[0]?.width).toBe(1280)

    const before = viewer.frames().length
    await run("a", "await page.mouse.click(100, 50)")
    await expect.poll(() => viewer.frames().length, { timeout: 5000 }).toBeGreaterThan(before)

    viewer.stop.abort()
    await expect(viewer.ended).rejects.toMatchObject({ code: "cancelled" })
  }, 30_000)

  it("tells the viewer where the pointer acts, before frames of what it did", async () => {
    await run("p", `await openTab(${JSON.stringify(PAGE)})`)
    const viewer = watch("p")
    await expect.poll(() => viewer.frames().length, { timeout: 5000 }).toBeGreaterThan(0)

    await run(
      "p",
      `await page.getByRole("button", { name: "Go" }).click(); await page.keyboard.press("Enter")`,
    )
    const pointers = () => viewer.events.filter((event) => event.type === "pointer")
    await expect.poll(() => pointers().length, { timeout: 5000 }).toBe(2)
    const [click, key] = pointers()
    expect(click).toMatchObject({
      kind: "click",
      x: 100,
      y: 50,
      label: "Go",
      box: { width: 200, height: 100 },
    })
    expect(key).toMatchObject({ kind: "press", label: "Enter" })
    expect(key).not.toHaveProperty("x")
    viewer.stop.abort()
  }, 30_000)

  it("follows the chat to a new tab, and keeps a still of the one it left", async () => {
    await run("b", `await openTab(${JSON.stringify(PAGE)})`)
    const viewer = watch("b")
    await expect.poll(() => viewer.frames().length, { timeout: 5000 }).toBeGreaterThan(0)
    const firstTab = viewer.tabs().at(-1)?.tabs[0]?.id

    await run("b", `await openTab("data:text/html,<title>Second</title><h1>second tab</h1>")`)
    await expect.poll(() => viewer.tabs().at(-1)?.tabs.length, { timeout: 5000 }).toBe(2)
    const secondTab = viewer.tabs().at(-1)?.tabs[1]?.id
    expect(viewer.tabs().at(-1)?.current).toBe(secondTab)
    await expect
      .poll(() => viewer.frames().some((frame) => frame.tab === secondTab && frame.url.includes("second")), {
        timeout: 5000,
      })
      .toBe(true)

    // The first tab no longer streams, but gets a still of its own once the agent has left it.
    const left = viewer.events.findIndex((event) => event.type === "tabs" && event.current === secondTab)
    const stillAfter = () =>
      viewer.events.slice(left).some((event) => event.type === "frame" && event.tab === firstTab)
    await expect.poll(stillAfter, { timeout: 5000 }).toBe(true)
  }, 30_000)

  it("keeps a sleeping tab's card, with the title it had", async () => {
    const first = `data:text/html,<title>First</title><h1>first</h1>`
    await run("s", `await openTab(${JSON.stringify(first)})`)
    await run("s", `await openTab(${JSON.stringify(PAGE)}); await openTab(${JSON.stringify(PAGE)})`)
    const viewer = watch("s")

    // Three cards; the first tab is asleep (only 2 run), but its card keeps its title.
    await expect.poll(() => viewer.tabs().at(-1)?.tabs.length, { timeout: 5000 }).toBe(3)
    const cards = viewer.tabs().at(-1)?.tabs ?? []
    expect(cards.map((card) => card.title)).toEqual(["First", "Green", "Green"])
    // The current (third) tab still streams.
    await expect
      .poll(() => viewer.frames().some((frame) => frame.tab === cards[2]?.id), { timeout: 5000 })
      .toBe(true)
  }, 30_000)

  it("closes a tab the person closes from the live view", async () => {
    await run("e", `await openTab(${JSON.stringify(PAGE)}); await openTab(${JSON.stringify(PAGE)})`)
    const viewer = watch("e")
    await expect.poll(() => viewer.tabs().at(-1)?.tabs.length, { timeout: 5000 }).toBe(2)
    const [first, second] = viewer.tabs().at(-1)?.tabs ?? []

    await browser["browser.closeTab"]({ session: "e", tab: second?.id ?? "" }, quiet)

    await expect
      .poll(
        () =>
          viewer
            .tabs()
            .at(-1)
            ?.tabs.map((tab) => tab.id),
        { timeout: 5000 },
      )
      .toEqual([first?.id])
    expect(viewer.tabs().at(-1)?.current).toBe(first?.id)
  }, 30_000)

  it("shows a second viewer the page and tabs at once, even when nothing is changing", async () => {
    await run("c", `await openTab(${JSON.stringify(PAGE)})`)
    const first = watch("c")
    await expect.poll(() => first.frames().length, { timeout: 5000 }).toBeGreaterThan(0)

    const second = watch("c")
    expect(second.tabs()).toHaveLength(1)
    expect(second.frames()).toHaveLength(1)
  }, 30_000)

  it("on a backed-up line, waits and then sends only the newest frame", async () => {
    await run("d", `await openTab(${JSON.stringify(PAGE)})`)
    let unsent = 1_000_000
    const viewer = watch("d", () => unsent)
    await new Promise((resolve) => setTimeout(resolve, 500))
    await run("d", "await page.mouse.click(100, 50)")
    expect(viewer.frames()).toEqual([])

    unsent = 0
    await expect.poll(() => viewer.frames().length, { timeout: 5000 }).toBe(1)
  }, 30_000)

  it("says where the agent points, just before it acts, and hides what it types in a password", async () => {
    const form = `data:text/html,<title>Form</title><button style="position:absolute;left:100px;top:200px;width:80px;height:40px">Send it</button><input type="password" aria-label="Password" style="position:absolute;left:100px;top:300px">`
    await run("p", `await openTab(${JSON.stringify(form)})`)
    const viewer = watch("p")
    await expect.poll(() => viewer.frames().length, { timeout: 5000 }).toBeGreaterThan(0)

    await run(
      "p",
      'await page.getByRole("button").click(); await page.getByLabel("Password").fill("hunter2")',
    )
    const pointers = viewer.events.filter((event) => event.type === "pointer")
    expect(pointers[0]).toMatchObject({ kind: "click", x: 140, y: 220, label: "Send it" })
    expect(pointers[1]).toMatchObject({ kind: "type", label: "•••••••" })
    expect(JSON.stringify(viewer.events)).not.toContain("hunter2")
  }, 30_000)

  it("hands you the browser: your clicks and typing land on its page", async () => {
    await run(
      "t",
      `await openTab('data:text/html,<title>Yours</title><input id="q" autofocus style="position:absolute;left:0;top:0;width:200px;height:40px">')`,
    )
    await browser["browser.input"](
      {
        session: "t",
        events: [
          { type: "down", x: 50, y: 20, t: 0 },
          { type: "up", x: 50, y: 20, t: 20 },
          { type: "text", text: "hello", t: 40 },
        ],
      },
      quiet,
    )
    await browser["browser.save"]({ session: "t" }, quiet)
    const result = await browser["browser.run"](
      { session: "t", code: 'console.log(await page.inputValue("#q"))' },
      quiet,
    )
    expect(result.content).toEqual([{ type: "text", text: "hello" }])
  }, 30_000)
})
