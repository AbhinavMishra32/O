/**
 * Your hands on the agent's browser (browser/take-over.ts): a drag lands as a drag, at the pace it was made,
 * and typing lands in the field.
 */
import type { BrowserInput } from "@app/protocol"
import { type Browser, chromium } from "playwright-core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { findBrowser } from "../src/browser/find-browser.ts"
import { play } from "../src/browser/take-over.ts"

const found = findBrowser()

/** A slider puzzle: drag the knob; the page keeps every pointer event it heard, with its time. */
const PAGE = `<!doctype html><title>Puzzle</title>
<div id="knob" style="position:absolute;left:10px;top:10px;width:40px;height:40px;background:red"></div>
<input id="field" style="position:absolute;left:10px;top:100px">
<script>
  window.heard = []
  for (const type of ["pointerdown", "pointermove", "pointerup"]) {
    document.addEventListener(type, (event) => {
      window.heard.push({ type, x: event.clientX, trusted: event.isTrusted, at: performance.now() })
    })
  }
</script>`

describe.skipIf(found === null)("your hands", () => {
  let browser: Browser

  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: found?.path })
  })

  afterAll(async () => {
    await browser?.close()
  })

  it("plays a drag as trusted pointer events, as far apart as they were made", async () => {
    const page = await browser.newPage()
    await page.setContent(PAGE)
    const drag: BrowserInput[] = [{ type: "down", x: 30, y: 30, t: 1000 }]
    for (let step = 1; step <= 10; step++)
      drag.push({ type: "move", x: 30 + step * 20, y: 30, t: 1000 + step * 16 })
    drag.push({ type: "up", x: 230, y: 30, t: 1200 })
    await play(page, drag)

    const heard = await page.evaluate(
      () =>
        (window as unknown as { heard: { type: string; x: number; trusted: boolean; at: number }[] }).heard,
    )
    const down = heard.find((one) => one.type === "pointerdown")
    expect(down).toMatchObject({ x: 30 })
    expect(heard.at(-1)).toMatchObject({ type: "pointerup", x: 230 })
    expect(heard.every((one) => one.trusted)).toBe(true)
    const dragged = heard.filter((one) => one.type === "pointermove" && one.at > (down?.at ?? 0))
    expect(dragged.length).toBeGreaterThanOrEqual(10)
    // Made over 200 ms, played over about as long: not all at once.
    expect((heard.at(-1)?.at ?? 0) - (down?.at ?? 0)).toBeGreaterThan(150)
    await page.close()
  })

  it("types text and presses the keys it knows, and no others", async () => {
    const page = await browser.newPage()
    await page.setContent(PAGE)
    await play(page, [
      { type: "down", x: 50, y: 110, t: 0 },
      { type: "up", x: 50, y: 110, t: 10 },
      { type: "text", text: "sam@example.com", t: 20 },
      { type: "key", key: "Backspace", t: 30 },
      { type: "key", key: "F12", t: 40 },
    ])
    expect(await page.inputValue("#field")).toBe("sam@example.co")
    await page.close()
  })
})
