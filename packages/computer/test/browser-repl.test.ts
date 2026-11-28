/**
 * The agent's REPL on a real Chromium, against a local test site: snapshots
 * (refs, what's kept and what's left out, iframes, the diff), acting on refs,
 * the persistent scope, the sandbox, images, errors, Stop, sign-ins
 * shared between chats, and tabs that sleep (browserheap) under the agent's code.
 *
 * Needs a browser on this machine (find-browser.ts); skipped without one.
 */
import type { BrowserCookie } from "@app/protocol"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { findBrowser } from "../src/browser/find-browser.ts"
import { BrowserSessions } from "../src/browser/sessions.ts"
import type { CookieStore } from "../src/server-cookies.ts"
import { startTestSite, type TestSite } from "./test-site.ts"

const found = findBrowser()

describe.skipIf(found === null)("the agent's REPL", () => {
  let site: TestSite
  let saved: BrowserCookie[] = []
  const cookies: CookieStore = {
    load: async () => [],
    save: (jar) => {
      saved = jar
    },
  }
  const sessions = new BrowserSessions({ cookies, executablePath: found?.path })
  const signal = new AbortController().signal

  beforeAll(async () => {
    site = await startTestSite()
  })

  afterAll(async () => {
    await site.close()
  })

  /** Runs code in a chat's REPL and returns what it printed, or throws its error. */
  async function run(chat: string, code: string): Promise<string> {
    const result = await sessions.run(chat, code, signal)
    if (result.error !== undefined) {
      throw new Error(result.error)
    }
    const texts: string[] = []
    for (const part of result.content) {
      if (part.type === "text") texts.push(part.text)
    }
    return texts.join("\n")
  }

  it("reads a page as a compact tree with refs, leaving out what isn't seen", async () => {
    const tree = await run(
      "a",
      `await openTab("${site.url}/"); const s1 = await snapshot(page); console.log(s1.tree)`,
    )

    expect(tree).toContain(`- title: "Test home" [url=${site.url}/]`)
    expect(tree).toMatch(/navigation "Main":\n\s+- link "Who am I" \[ref=e\d+\]/)
    expect(tree).toMatch(/heading "Welcome" \[ref=e\d+\] \[level=1\]/)
    expect(tree).toMatch(/button "Save" \[ref=e\d+\]/)
    // A div with its own pointer cursor and onclick is clickable, and says why.
    expect(tree).toMatch(/generic "Open card" \[ref=e\d+\] cursor:pointer onclick/)
    expect(tree).toMatch(
      /combobox "Fruit" \[ref=e\d+\]:\n\s+- option "Apple" value="a"\n\s+- option "Banana" \(selected\) value="b"/,
    )
    expect(tree).toMatch(/textbox "Name" \[ref=e\d+\] \[placeholder="Your name"\]/)
    // The password's value never shows; the hidden link isn't there; wrappers collapsed away.
    expect(tree).toContain("[redacted]")
    expect(tree).not.toContain("hunter2")
    expect(tree).not.toContain("Hidden link")
    // The iframe's content is inside it, with refs of its own.
    expect(tree).toMatch(/iframe "Embedded" \[ref=e\d+\]:\n\s+- button "Inner button" \[ref=f1e\d+\]/)
  }, 60_000)

  it("acts on refs, then shows only what changed", async () => {
    const out = await run(
      "a",
      `const s2 = await snapshot(page)
       const save = s2.tree.match(/button "Save" \\[ref=(e\\d+)\\]/)[1]
       await page.locator(save).click()
       const s3 = await snapshot(page)
       console.log(s3.diff)`,
    )
    expect(out).toMatch(/^@@ /)
    expect(out).toMatch(/-\s+- button "Save"/)
    expect(out).toMatch(/\+\s+- button "Saved"/)
    expect(out).toContain("All saved")
  }, 60_000)

  it("clicks inside an iframe by its ref", async () => {
    const out = await run(
      "a",
      `const s4 = await snapshot(page)
       const inner = s4.tree.match(/button "Inner button" \\[ref=(f1e\\d+)\\]/)[1]
       await page.locator(inner).click()
       console.log((await snapshot(page)).diff)`,
    )
    expect(out).toContain('button "Pressed"')
  }, 60_000)

  it("lays the page out at a phone's size", async () => {
    const width = await run(
      "phone",
      `await openTab("${site.url}/"); await page.setViewportSize({ width: 390, height: 844 }); console.log(await page.evaluate(() => window.innerWidth))`,
    )
    expect(width).toBe("390")
  })

  it("keeps what one call declares for the next, and page is the current tab", async () => {
    await run("b", `const firstTab = await openTab("${site.url}/whoami"); const count = 41`)
    expect(
      await run(
        "b",
        "console.log(count + 1, firstTab === page, tabs.length, page.url().endsWith('/whoami'))",
      ),
    ).toBe("42 true 1 true")
    await run("b", `await openTab("${site.url}/")`)
    expect(await run("b", "console.log(tabs.length, page === tabs[1], firstTab === tabs[0])")).toBe(
      "2 true true",
    )
    await run("b", "await closeTab(page)")
    expect(await run("b", "console.log(tabs.length, page === firstTab)")).toBe("1 true")
  }, 60_000)

  it("closes a chat's whole browser when its work is over, and starts it fresh after", async () => {
    await run("closing", `await openTab("${site.url}/whoami"); const kept = 1`)
    expect(sessions.session("closing")?.browser.tabs).toHaveLength(1)
    await sessions.closeSession("closing")
    expect(sessions.session("closing")).toBeUndefined()
    expect(await run("closing", "console.log(typeof kept, tabs.length)")).toBe("undefined 0")
    await sessions.closeSession("never-opened")
  }, 60_000)

  it("opens web addresses only, never this machine's files or the browser's own pages", async () => {
    for (const address of ["file:///etc/passwd", "view-source:file:///etc/passwd", "chrome://version"]) {
      await expect(run("files", `await openTab("${address}")`)).rejects.toThrow("only opens web addresses")
    }
    // Nor from inside a page.
    await run("files", `await openTab("${site.url}/")`)
    await expect(run("files", 'await page.goto("file:///etc/passwd")')).rejects.toThrow(
      "only opens web addresses",
    )
    await sessions.run("files", 'await page.evaluate(() => { location.href = "file:///etc/passwd" })', signal)
    await sessions.run("files", 'await page.evaluate(() => { window.open("file:///etc/passwd") })', signal)
    const seen = await run("files", "for (const tab of tabs) console.log(tab.url(), await tab.content())")
    expect(seen).not.toContain("root:")
  }, 60_000)

  it("keeps the browser's insides out of reach", async () => {
    const out = await run(
      "c",
      `await openTab("${site.url}/")
       console.log(typeof page.context, typeof page.constructor, typeof page.__proto__)
       let escaped = "no"
       try { escaped = page.goto.constructor("return typeof process")() } catch (e) { escaped = "blocked" }
       console.log(escaped, typeof process, typeof require, typeof fetch)`,
    )
    expect(out).toBe("undefined undefined undefined\nblocked undefined undefined undefined")
  }, 60_000)

  it("runs a function in the page with page.evaluate", async () => {
    expect(await run("c", "console.log(await page.evaluate(() => document.title))")).toBe("Test home")
    expect(await run("c", "console.log(await page.evaluate((n) => n * 2, 21))")).toBe("42")
    // An expression in brackets is its value, not a function to call.
    expect(await run("c", 'console.log(await page.evaluate("(document.title)"))')).toBe("Test home")
    expect(await run("c", 'console.log((await page.evaluate("({ t: document.title })")).t)')).toBe(
      "Test home",
    )
    expect(await run("c", 'console.log(await page.evaluate("() => document.title"))')).toBe("Test home")
  }, 60_000)

  it("waits for a function in the page to come out truthy", async () => {
    expect(
      await run(
        "c",
        "await page.evaluate(() => setTimeout(() => { window.__ready = 'yes' }, 300)); console.log(await page.waitForFunction(() => window.__ready))",
      ),
    ).toBe("yes")
  }, 60_000)

  it("names a Playwright call this browser doesn't have", async () => {
    const result = await sessions.run("c", "await page.waitForEvent('download')", signal)
    expect(result.error).toContain("not a function")
    expect(result.error).toContain(".waitForEvent()")
  }, 60_000)

  it("shows the model images with display()", async () => {
    const result = await sessions.run("c", "display(await page.screenshot()); console.log('after')", signal)
    expect(result.content[0]).toMatchObject({ type: "image", mimeType: "image/jpeg" })
    expect(result.content[1]).toEqual({ type: "text", text: "after" })

    const annotated = await sessions.run(
      "c",
      "await snapshot(page); display(await annotatedScreenshot(page))",
      signal,
    )
    expect(annotated.content[0]).toMatchObject({ type: "image", mimeType: "image/png" })
  }, 60_000)

  it("fails at once on a ref that isn't on the page", async () => {
    const started = Date.now()
    const result = await sessions.run("c", "await page.locator('e999').click()", signal)
    expect(result.error).toContain("no element e999")
    expect(Date.now() - started).toBeLessThan(3000)
  }, 60_000)

  it("says where the code went wrong, and keeps what it printed before", async () => {
    const result = await sessions.run("c", "console.log('before')\nnotAFunction()", signal)
    expect(result.content).toEqual([{ type: "text", text: "before" }])
    expect(result.error).toMatch(/ReferenceError: 'notAFunction' is not defined\n.*repl\.js:2/)
  }, 60_000)

  it("stops when Stop is pressed", async () => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 200)
    const result = await sessions.run("c", "await sleep(20000); console.log('never')", stop.signal)
    expect(result.error).toContain("Stopped.")
  }, 60_000)

  it("shares a sign-in in one chat with every other chat, and with the server", async () => {
    await run("d", `await openTab("${site.url}/login")`)
    expect(saved.some((cookie) => cookie.name === "session" && cookie.value === "abc123")).toBe(true)

    const out = await run(
      "e",
      `await openTab("${site.url}/whoami"); console.log((await snapshot(page)).tree)`,
    )
    expect(out).toContain("You are: session=abc123")
  }, 60_000)

  /** Each of the chat's tabs: "live" or "asleep". */
  function states(chat: string): string[] {
    return sessions.session(chat)?.browser.tabs.map((tab) => tab.state) ?? []
  }

  it("keeps the 2 tabs used last running; a page from an earlier call still works after its tab slept", async () => {
    await run("s", `const home = await openTab("${site.url}/"); const saveButton = home.locator("#save")`)
    await run("s", `await openTab("${site.url}/whoami"); await openTab("${site.url}/login")`)
    expect(states("s")).toEqual(["asleep", "live", "live"])

    // The title comes from what the tab kept; the click wakes it, on its new page.
    const out = await run(
      "s",
      `console.log(await home.title()); await saveButton.click(); console.log(await home.textContent("#status"))`,
    )
    expect(out).toBe("Test home\nAll saved")
    expect(states("s")).toEqual(["live", "asleep", "live"])
  }, 60_000)

  it("asks for a new snapshot when a ref is from before its tab slept", async () => {
    const tree = await run(
      "r",
      `const r1 = await openTab("${site.url}/"); console.log((await snapshot(r1)).tree)`,
    )
    const ref = tree.match(/button "Save" \[ref=(e\d+)\]/)?.[1]
    expect(ref).toBeDefined()
    await run("r", `await openTab("${site.url}/whoami"); await openTab("${site.url}/login")`)
    expect(states("r")[0]).toBe("asleep")

    await expect(run("r", `await r1.locator("${ref}").click()`)).rejects.toThrow("Take a new snapshot")
  }, 60_000)

  it("makes a tab the page opens itself the current one", async () => {
    await run("p", `await openTab("${site.url}/opener"); await page.locator("#open").click()`)
    await expect.poll(() => sessions.session("p")?.browser.tabs.length).toBe(2)

    const out = await run("p", `console.log(tabs.length, page.url())`)
    expect(out).toBe(`2 ${site.url}/whoami`)
  }, 60_000)

  it("closes a chat's browser while the page is still working on something, and carries on", async () => {
    // The call ends with the page's wait still pending; closing the chat frees the REPL under it.
    await run("q", `await openTab("${site.url}/"); page.waitForTimeout(1500); console.log("started")`)
    await sessions.closeSession("q")
    // The wait settles after the REPL is gone: nothing may touch its freed memory (it crashed the process).
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    expect(await run("r", `console.log(1 + 1)`)).toBe("2")
  }, 60_000)
})
