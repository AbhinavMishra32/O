/**
 * The browser sign-ins a user's agents share: kept encrypted, one jar per
 * user, and nobody else's.
 */

import { schema } from "@app/db"
import type { BrowserCookie } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { MAX_COOKIES } from "../src/computers/browser-cookies.ts"
import { createTestCore } from "./helpers.ts"

function cookie(name: string, value: string): BrowserCookie {
  return {
    name,
    value,
    domain: ".github.com",
    path: "/",
    expires: -1,
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
  }
}

describe("browser cookies", () => {
  it("are empty until the browser has some", () => {
    const core = createTestCore()
    expect(core.browserCookies.load("alice")).toEqual([])
  })

  it("keep the whole jar, replaced on each save", () => {
    const core = createTestCore()
    core.browserCookies.save("alice", [cookie("session", "one")])
    core.browserCookies.save("alice", [cookie("session", "two"), cookie("theme", "dark")])

    expect(core.browserCookies.load("alice")).toEqual([cookie("session", "two"), cookie("theme", "dark")])
  })

  it("are encrypted in the database", () => {
    const core = createTestCore()
    core.browserCookies.save("alice", [cookie("session", "very-secret-session")])

    const row = core.db.select().from(schema.browserCookies).get()
    expect(row?.cookies).toMatch(/^v1\./)
    expect(row?.cookies).not.toContain("very-secret-session")
  })

  it("are each user's own", () => {
    const core = createTestCore()
    core.browserCookies.save("alice", [cookie("session", "alice's")])
    expect(core.browserCookies.load("bob")).toEqual([])
  })

  it("can all be cleared: signed out of everything", () => {
    const core = createTestCore()
    core.browserCookies.save("alice", [cookie("session", "one")])
    core.browserCookies.clear("alice")
    expect(core.browserCookies.load("alice")).toEqual([])
  })

  it("keep at most MAX_COOKIES, the newest", () => {
    const core = createTestCore()
    const many: BrowserCookie[] = []
    for (let i = 0; i < MAX_COOKIES + 3; i++) {
      many.push(cookie(`c${i}`, "x"))
    }
    core.browserCookies.save("alice", many)

    const kept = core.browserCookies.load("alice")
    expect(kept).toHaveLength(MAX_COOKIES)
    expect(kept[0]?.name).toBe("c3")
  })
})
