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
  it("are empty until the browser has some", async () => {
    const core = await createTestCore()
    expect(await core.browserCookies.load("alice")).toEqual([])
  })

  it("keep the whole jar, replaced on each save", async () => {
    const core = await createTestCore()
    await core.browserCookies.save("alice", [cookie("session", "one")])
    await core.browserCookies.save("alice", [cookie("session", "two"), cookie("theme", "dark")])

    expect(await core.browserCookies.load("alice")).toEqual([
      cookie("session", "two"),
      cookie("theme", "dark"),
    ])
  })

  it("are encrypted in the database", async () => {
    const core = await createTestCore()
    await core.browserCookies.save("alice", [cookie("session", "very-secret-session")])

    const row = (await core.db.select().from(schema.browserCookies).limit(1))[0]
    expect(row?.cookies).toMatch(/^v1\./)
    expect(row?.cookies).not.toContain("very-secret-session")
  })

  it("are each user's own", async () => {
    const core = await createTestCore()
    await core.browserCookies.save("alice", [cookie("session", "alice's")])
    expect(await core.browserCookies.load("bob")).toEqual([])
  })

  it("can all be cleared: signed out of everything", async () => {
    const core = await createTestCore()
    await core.browserCookies.save("alice", [cookie("session", "one")])
    await core.browserCookies.clear("alice")
    expect(await core.browserCookies.load("alice")).toEqual([])
  })

  it("keep at most MAX_COOKIES, the newest", async () => {
    const core = await createTestCore()
    const many: BrowserCookie[] = []
    for (let i = 0; i < MAX_COOKIES + 3; i++) {
      many.push(cookie(`c${i}`, "x"))
    }
    await core.browserCookies.save("alice", many)

    const kept = await core.browserCookies.load("alice")
    expect(kept).toHaveLength(MAX_COOKIES)
    expect(kept[0]?.name).toBe("c3")
  })
})
