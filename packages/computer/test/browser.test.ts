/** The browser's small rules: addresses, who it says it is, and which browser on this machine it starts. */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, expect, it } from "vitest"
import { addressOf, webAddress } from "../src/browser/agent-page.ts"
import { findBrowser } from "../src/browser/find-browser.ts"
import { userAgentFor } from "../src/browser/sessions.ts"

describe("the browser", () => {
  it("adds https:// to an address without a scheme, and leaves others alone", () => {
    expect(addressOf("example.com")).toBe("https://example.com")
    expect(addressOf("  news.ycombinator.com/item?id=1 ")).toBe("https://news.ycombinator.com/item?id=1")
    expect(addressOf("http://localhost:3000")).toBe("http://localhost:3000")
  })

  it("only takes web addresses", () => {
    expect(webAddress("example.com")).toBe("https://example.com")
    expect(webAddress("about:blank")).toBe("about:blank")
    for (const address of [
      "file:///etc/passwd",
      "FILE:///etc/passwd",
      " file:/etc",
      "chrome://settings",
      "javascript:1",
    ]) {
      expect(() => webAddress(address)).toThrow("only opens web addresses")
    }
  })

  it("says it's an ordinary Chrome on this kind of machine, not a headless one", () => {
    expect(userAgentFor("141.0.7390.37", "linux")).toContain("(X11; Linux x86_64)")
    const mac = userAgentFor("141.0.7390.37", "darwin")
    expect(mac).toContain("Macintosh")
    expect(mac).toContain("Chrome/141.0.0.0")
    expect(mac).not.toContain("Headless")
  })

  it("starts the browser you name, and none when it isn't there", () => {
    const named = join(mkdtempSync(join(tmpdir(), "browser-")), "my-browser")
    expect(findBrowser({ BROWSER_PATH: named })).toBeNull()
    mkdirSync(dirname(named), { recursive: true })
    writeFileSync(named, "")
    expect(findBrowser({ BROWSER_PATH: named })?.path).toBe(named)
  })
})
