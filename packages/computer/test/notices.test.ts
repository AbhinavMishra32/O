/**
 * Notices a page shows for a moment (a toast, an alert) are in the next snapshot, once, though they're gone by then.
 */
import { type Browser, chromium } from "playwright-core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { findBrowser } from "../src/browser/find-browser.ts"
import { watchNotices } from "../src/browser/notices.ts"
import { snapshot } from "../src/browser/snapshot.ts"

const found = findBrowser()

/** A sign-in step whose Continue shows a toast in a live region for a moment, as X's does. */
const PAGE = `<!doctype html><title>Sign in</title>
<input aria-label="Email or username"><button id="go">Continue</button>
<section aria-label="Notifications" aria-live="polite"></section>
<div id="status"></div>
<script>
  document.getElementById("go").onclick = () => {
    const toast = document.createElement("div")
    toast.innerHTML = "<span>Sorry, we could not</span> <span>find your account.</span>"
    document.querySelector("section").append(toast)
    setTimeout(() => toast.remove(), 50)
  }
</script>`

describe.skipIf(found === null)("a page's notices", () => {
  let browser: Browser

  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: found?.path })
  })

  afterAll(async () => {
    await browser?.close()
  })

  it("says a toast that's already gone, once, in the tree and the diff", async () => {
    const context = await browser.newContext()
    await context.addInitScript(watchNotices)
    const page = await context.newPage()
    await page.setContent(PAGE)
    const before = await snapshot(page)
    expect(before.tree).not.toContain("notice")

    await page.click("#go")
    await page.waitForFunction(() => document.querySelector("section")?.childElementCount === 0)
    const after = await snapshot(page)
    expect(after.diff).toContain('- notice: "Sorry, we could not find your account."')
    expect(after.tree).toContain('- notice: "Sorry, we could not find your account."')

    const again = await snapshot(page)
    expect(again.tree).not.toContain("notice")
    await context.close()
  })

  it("says a page asked to print, and opens no print dialog that would hang every command after it", async () => {
    const context = await browser.newContext()
    await context.addInitScript(watchNotices)
    const page = await context.newPage()
    await page.setContent(`<!doctype html><button id="print" onclick="window.print()">Print</button>`)
    await page.click("#print")
    // The page still answers: a dialog would have blocked this.
    expect(await page.evaluate(() => 1 + 1)).toBe(2)
    expect((await snapshot(page)).tree).toContain("The page asked to print.")
    await context.close()
  })

  it("hears an alert put anywhere, and a status line's text changing, on a page opened before it watched", async () => {
    const page = await browser.newPage()
    await page.setContent(PAGE)
    await snapshot(page)

    await page.evaluate(() => {
      const alert = document.createElement("p")
      alert.setAttribute("role", "alert")
      alert.textContent = "Wrong password."
      document.body.append(alert)
      const status = document.getElementById("status") as HTMLElement
      status.setAttribute("role", "status")
      status.textContent = "Saved."
    })
    const after = await snapshot(page)
    expect(after.diff).toContain('- notice: "Wrong password."')
    expect(after.diff).toContain('- notice: "Saved."')
    await page.close()
  })
})
