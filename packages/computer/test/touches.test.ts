/**
 * What the agent touches, with its picture (browser/touches.ts), on a real Chromium: the element cut out before and
 * after, sharp, wherever the page is scrolled; a password kept out of it; what it reads, scrolls and which tab it is on.
 *
 * Needs a browser on this machine (find-browser.ts); skipped without one.
 */
import type { BrowserTouch, FilmPiece } from "@app/protocol"
import { afterAll, describe, expect, it } from "vitest"
import { findBrowser } from "../src/browser/find-browser.ts"
import { areaAround } from "../src/browser/touches.ts"
import type { HandlerCall } from "../src/handler.ts"
import { browserHandlers } from "../src/handlers/browser.ts"

const found = findBrowser()

/** A form far down a long page. */
const PAGE = `data:text/html,<title>Form</title><body style="margin:0"><div style="height:1500px"></div>
<input aria-label="City" style="width:200px;height:30px"><input aria-label="Pin" type="password" style="width:200px;height:30px">
<button style="width:120px;height:40px;background:rgb(0,120,0);border:0" onclick="this.style.background='rgb(200,0,0)'">Save</button></body>`

describe.skipIf(found === null)("what the agent touches", () => {
  const browser = browserHandlers({
    cookies: { load: async () => [], save: () => {} },
    executablePath: found?.path,
  }).handlers
  const never = new AbortController().signal

  afterAll(async () => {
    await browser["browser.closeSession"]({ session: "t" }, call([]))
  })

  /** What was said before there were pictures of it. */
  const early: BrowserTouch[] = []
  /** The files of the pages, by fingerprint. */
  const pieces = new Set<string>()

  function call(touches: BrowserTouch[], files = new Set<string>()): HandlerCall {
    return {
      signal: never,
      chunk: (data) => {
        const chunk: BrowserTouch | FilmPiece = JSON.parse(data)
        if ("piece" in chunk) files.add(chunk.piece)
        else if (chunk.at === undefined || chunk.picture !== undefined) touches.push(chunk)
        else early.push(chunk)
      },
      unsentBytes: () => 0,
    }
  }

  async function run(code: string): Promise<BrowserTouch[]> {
    const touches: BrowserTouch[] = []
    const result = await browser["browser.run"]({ session: "t", code, film: true }, call(touches, pieces))
    if (result.error !== undefined) throw new Error(result.error)
    return touches
  }

  it("shows the element before and after, sharp", async () => {
    const opened = await run(`await openTab(${JSON.stringify(PAGE)})`)
    expect(opened).toMatchObject([
      { id: 1, kind: "go" },
      { id: 1, kind: "go", around: { x: 0, y: 0 } },
    ])

    const touches = await run(`await page.getByRole("button", { name: "Save" }).click()`)
    expect(touches).toHaveLength(2)
    const [before, after] = touches
    expect(before).toMatchObject({ id: 1, kind: "click", name: "Save", box: { width: 120, height: 40 } })
    expect(before?.after).toBeUndefined()
    expect(after?.id).toBe(1)

    const { picture, box } = after ?? {}
    if (picture === undefined || box === undefined || after?.after === undefined)
      throw new Error("no pictures")
    const middle = { x: box.x + 10, y: box.y + box.height / 2 }
    const first = await pixel(picture.jpeg, middle)
    const second = await pixel(after.after, middle)
    expect(after?.around).toMatchObject({ width: 1280, height: 800 })
    // It was 1500 pixels down: the page itself is there, scrolled to it, so there are no pictures of the way.
    expect(after?.shot?.scroll.y).toBeGreaterThan(400)
    expect(after?.scroll).toBeUndefined()
    expect(after?.look).toMatchObject({ plain: false })
    expect(first.width).toBe(picture.width * 2.5)
    expect(first.color[1]).toBeGreaterThan(90)
    expect(first.color[0]).toBeLessThan(40)
    expect(second.color[0]).toBeGreaterThan(160)
  }, 30_000)

  it("says at once what it's about to touch, and where", async () => {
    await run(`await page.goto(${JSON.stringify(PAGE)})`)
    early.length = 0
    const touches = await run(`await page.getByRole("button", { name: "Save" }).click()`)
    expect(early).toMatchObject([{ id: 1, kind: "click", name: "Save", at: { width: 120, height: 40 } }])
    expect(touches[0]).toMatchObject({ id: 1, at: early[0]?.at })
  }, 30_000)

  it("says what was typed, but never a password", async () => {
    const touches = await run(
      `await page.getByLabel("City").fill("Paris"); await page.getByLabel("Pin").fill("hunter22"); await page.keyboard.type("more")`,
    )
    expect(touches.find((touch) => touch.id === 1)).toMatchObject({
      kind: "type",
      name: "City",
      text: "Paris",
    })
    expect(touches.some((touch) => touch.id === 1 && touch.after !== undefined)).toBe(true)
    const secret = touches.filter((touch) => touch.id === 2)
    expect(secret).toHaveLength(1)
    expect(secret[0]).toMatchObject({ name: "Pin", text: "••••••••" })
    expect(touches.at(-1)).toMatchObject({ id: 3, text: "••••" })
  }, 30_000)

  it("shows the text in a field the page swaps for another as it's typed in", async () => {
    const swapping = `data:text/html,<title>Swap</title><input aria-label="Search" style="width:200px;height:30px" oninput="
      const other = document.createElement('textarea'); other.style = 'width:200px;height:30px'; other.value = this.value
      this.replaceWith(other); other.focus()">`
    await run(`await page.goto(${JSON.stringify(swapping)})`)
    const touches = await run(`await page.getByLabel("Search").fill("Alan")`)
    expect(touches).toHaveLength(2)
    expect(touches[1]?.after).toBeDefined()
  }, 30_000)

  it("shows the lines it reads, once", async () => {
    const text = `data:text/html,<title>Tea</title><main style="width:400px;font:16px sans-serif"><h1>Tea</h1><p>${"Warm the pot first. ".repeat(12)}</p></main>`
    await run(`await page.goto(${JSON.stringify(text)})`)
    const touches = await run(
      `await snapshot(page); await page.locator("main").innerText(); await snapshot(page)`,
    )
    expect(touches).toHaveLength(1)
    const [read] = touches
    expect(read).toMatchObject({ kind: "read", words: 49 })
    expect(read?.lines?.length).toBeGreaterThan(3)
    expect(read?.around?.jpeg).toBeDefined()
    for (const line of read?.lines ?? []) expect(line.y + line.height).toBeLessThan(read?.around?.height ?? 0)
  }, 30_000)

  it("shows the page scrolling, by the wheel or by code", async () => {
    await run(`await page.goto(${JSON.stringify(PAGE)})`)
    const touches = await run(
      `await page.mouse.wheel(0, 400); await page.evaluate(() => window.scrollTo(0, 100)); await page.evaluate(() => window.scrollTo(0, 100))`,
    )
    expect(touches.map(({ kind, scroll }) => [kind, scroll?.[0]?.top])).toEqual([
      ["scroll", -400],
      ["scroll", 300],
    ])
  }, 30_000)

  it("sends the page itself with a touch, as it was and what came of it, only when asked", async () => {
    await run(`await page.goto(${JSON.stringify(PAGE)})`)
    const code = `await page.getByLabel("City").fill("Oslo")`
    const touch = (await run(code)).at(-1)
    expect(touch?.shot?.fields).toEqual([])
    expect(touch?.then?.fields).toMatchObject([{ tag: "input", value: "Oslo" }])
    expect(pieces.has(touch?.shot?.html ?? "")).toBe(true)

    const plain: BrowserTouch[] = []
    const files = new Set<string>()
    await browser["browser.run"]({ session: "t", code }, call(plain, files))
    expect(files.size).toBe(0)
    expect(plain.at(-1)?.shot).toBeUndefined()
    expect(plain.at(-1)?.around).toBeDefined()
  }, 30_000)

  it("says when it's on another tab, and which came and went", async () => {
    const other = "data:text/html,<title>Other</title><button>Go</button>"
    const opened = await run(`globalThis.first = page; await openTab(${JSON.stringify(other)})`)
    expect(opened[0]?.tabs?.list.map(({ state }) => state)).toEqual([undefined, "opened"])
    expect(opened[0]?.fresh).toBe(true)
    // A tab that's open already goes on to its next page: nothing new to type in.
    expect((await run(`await page.goto(${JSON.stringify(other)})`))[0]?.fresh).toBe(false)
    expect(opened[0]?.tabs?.to).toBe(opened[0]?.tabs?.list[1]?.id)
    const same = await run(`await page.getByRole("button").click()`)
    // Another call: it says which there are, though it's on the same one.
    expect(same[0]?.tabs?.list).toHaveLength(2)
    expect(same[0]?.tabs?.from).toBe(same[0]?.tabs?.to)
    const back = await run(`await closeTab(page); await first.keyboard.press("Tab")`)
    expect(back[0]?.tabs?.list.map(({ state }) => state)).toEqual([undefined, "closed"])
  }, 30_000)

  it("shows every one of them, however many", async () => {
    const touches = await run(`for (let i = 0; i < 30; i++) await page.keyboard.press("Tab")`)
    expect(touches).toHaveLength(30)
  }, 30_000)

  /** One pixel of a JPEG, read by the browser itself. `at` is in the page's pixels: the picture is 2.5 times that. */
  async function pixel(
    jpeg: string,
    at: { x: number; y: number },
  ): Promise<{ width: number; color: number[] }> {
    const result = await browser["browser.run"](
      {
        session: "t",
        code: `console.log(JSON.stringify(await page.evaluate(async ([jpeg, x, y]) => {
          const image = new Image()
          image.src = "data:image/jpeg;base64," + jpeg
          await image.decode()
          const canvas = document.createElement("canvas")
          canvas.width = image.width
          canvas.height = image.height
          const context = canvas.getContext("2d")
          context.drawImage(image, 0, 0)
          return { width: image.width, color: [...context.getImageData(x * 2.5, y * 2.5, 1, 1).data] }
        }, ${JSON.stringify([jpeg, at.x, at.y])})))`,
      },
      call([]),
    )
    const [part] = result.content
    if (part?.type !== "text") throw new Error(result.error ?? "nothing came back")
    return JSON.parse(part.text)
  }
})

describe("areaAround", () => {
  it("keeps a margin, inside the window", () => {
    expect(areaAround({ x: 0, y: 100, width: 100, height: 20 }, null)).toEqual({
      x: 0,
      y: 92,
      width: 116,
      height: 36,
    })
  })
  it("shows the middle of something huge", () => {
    const area = areaAround({ x: 0, y: 0, width: 1200, height: 700 }, null)
    expect(area).toEqual({ x: 0, y: 190, width: 1216, height: 320 })
  })
})
