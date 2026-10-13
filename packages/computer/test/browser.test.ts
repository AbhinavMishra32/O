/**
 * The browser handler's small rules. (The browser itself, Chromium driven by
 * Playwright, runs in our image: it's tried for real on Docker.)
 */
import { describe, expect, it } from "vitest"
import { addressOf, keysFor, userAgentFor } from "../src/handlers/browser.ts"

describe("the browser handler", () => {
  it("adds https:// to an address without a scheme, and leaves others alone", () => {
    expect(addressOf("example.com")).toBe("https://example.com")
    expect(addressOf("  news.ycombinator.com/item?id=1 ")).toBe("https://news.ycombinator.com/item?id=1")
    expect(addressOf("http://localhost:3000")).toBe("http://localhost:3000")
    expect(addressOf("about:blank")).toBe("about:blank")
  })

  it("reads key names the way people write them", () => {
    expect(keysFor("ctrl+a")).toBe("Control+a")
    expect(keysFor("cmd+shift+t")).toBe("Meta+Shift+t")
    expect(keysFor("return")).toBe("Enter")
    expect(keysFor("esc")).toBe("Escape")
    expect(keysFor("PageDown")).toBe("PageDown")
  })

  it("says it's an ordinary Chrome, not a headless one", () => {
    const agent = userAgentFor("141.0.7390.37")
    expect(agent).toContain("Chrome/141.0.0.0")
    expect(agent).not.toContain("Headless")
  })
})
