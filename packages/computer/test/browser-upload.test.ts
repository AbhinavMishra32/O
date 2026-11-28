/**
 * The REPL's Playwright calls agents reach for beyond the basics: uploading the agent's
 * files (a file input, or a button that opens a file picker), $/$$eval and closing a tab;
 * and errors that say what to do: a method a page or locator doesn't have names the ones
 * it does, and `page` with no tab open says how to open one.
 *
 * Needs a browser on this machine (find-browser.ts); skipped without one.
 */
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { findBrowser } from "../src/browser/find-browser.ts"
import { BrowserSessions } from "../src/browser/sessions.ts"
import { uploadReader } from "../src/handlers/files.ts"

const found = findBrowser()

const FORM = `data:text/html,${encodeURIComponent(`<!doctype html><title>Apply</title>
<label>CV <input id="cv" type="file"></label>
<input id="hidden" type="file" style="display:none">
<button id="pick" onclick="document.getElementById('hidden').click()">Attach résumé</button>
<ul><li>one</li><li>two</li></ul>`)}`

describe.skipIf(found === null)("the REPL's uploads and fuller Playwright", () => {
  const home = mkdtempSync(join(tmpdir(), "upload-"))
  writeFileSync(join(home, "resume.pdf"), "%PDF-1.4 my resume")
  const sessions = new BrowserSessions({
    cookies: { load: async () => [], save: () => {} },
    executablePath: found?.path,
    readUpload: uploadReader(home, null),
  })
  const signal = new AbortController().signal

  afterAll(async () => {
    await sessions.close()
  })

  async function run(chat: string, code: string): Promise<string> {
    const result = await sessions.run(chat, code, signal)
    if (result.error !== undefined) throw new Error(result.error)
    return result.content.map((part) => (part.type === "text" ? part.text : "")).join("\n")
  }

  it("uploads a workspace file through a file input", async () => {
    const out = await run(
      "u",
      `await openTab(${JSON.stringify(FORM)})
await page.locator("#cv").setInputFiles("resume.pdf")
console.log(await page.evaluate(async () => { const f = document.getElementById("cv").files[0]; return f.name + " " + f.type + " " + (await f.text()) }))`,
    )
    expect(out).toBe("resume.pdf application/pdf %PDF-1.4 my resume")
  }, 60_000)

  it("uploads through a button that opens a file picker", async () => {
    const out = await run(
      "u",
      `await page.setInputFiles("#pick", ["resume.pdf"])
console.log(await page.$eval("#hidden", (input) => input.files[0].name))`,
    )
    expect(out).toBe("resume.pdf")
  }, 60_000)

  it("says so when the file isn't there", async () => {
    const result = await sessions.run("u", `await page.locator("#cv").setInputFiles("nope.pdf")`, signal)
    expect(result.error).toContain("No such file or folder: nope.pdf")
  }, 60_000)

  it("has $, $$eval and close", async () => {
    const out = await run(
      "u",
      `console.log(await page.$$eval("li", (items) => items.map((item) => item.textContent).join(",")))
console.log(await page.$("#missing"))
await page.close()
console.log(tabs.length)`,
    )
    expect(out).toBe("one,two\nnull\n0")
  }, 60_000)

  it("says how to open a tab when page is null", async () => {
    const result = await sessions.run("u", `await page.goto("example.com")`, signal)
    expect(result.error).toContain("of null")
    expect(result.error).toContain("`page` is null: this chat has no tab open")
    expect(result.error).toContain("await openTab(url)")
  }, 60_000)

  it("names the methods a locator has when it lacks one", async () => {
    await run("u", `await openTab(${JSON.stringify(FORM)})`)
    const result = await sessions.run("u", `await page.locator("#cv").uploadFile("resume.pdf")`, signal)
    expect(result.error).toContain("not a function")
    expect(result.error).toContain("A locator has no .uploadFile(). It has:")
    expect(result.error).toContain("setInputFiles")
  }, 60_000)
})
