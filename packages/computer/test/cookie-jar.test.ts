/**
 * The shared cookie jar's rules: what counts as a change, and how changes
 * spread, so a sign-in or sign-out in one agent's browser reaches all of them.
 */
import type { BrowserCookie } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { applyChanges, changesBetween, hasChanges, unexpired } from "../src/cookie-jar.ts"

function cookie(name: string, value: string, more: Partial<BrowserCookie> = {}): BrowserCookie {
  return {
    name,
    value,
    domain: ".github.com",
    path: "/",
    expires: -1,
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    ...more,
  }
}

describe("the cookie jar", () => {
  it("sees a sign-in as a new cookie", () => {
    const changes = changesBetween([], [cookie("session", "abc")])
    expect(changes).toEqual({ set: [cookie("session", "abc")], removed: [] })
  })

  it("sees a changed value, and nothing when nothing changed", () => {
    expect(changesBetween([cookie("session", "abc")], [cookie("session", "xyz")]).set).toEqual([
      cookie("session", "xyz"),
    ])
    expect(hasChanges(changesBetween([cookie("session", "abc")], [cookie("session", "abc")]))).toBe(false)
  })

  it("sees a sign-out as a removed cookie", () => {
    const changes = changesBetween(
      [cookie("session", "abc"), cookie("theme", "dark")],
      [cookie("theme", "dark")],
    )
    expect(changes).toEqual({ set: [], removed: [cookie("session", "abc")] })
  })

  it("tells cookies apart by name, domain and path", () => {
    const github = cookie("session", "a")
    const gitlab = cookie("session", "b", { domain: ".gitlab.com" })
    expect(changesBetween([github], [github, gitlab]).set).toEqual([gitlab])
  })

  it("spreads changes into another list", () => {
    const other = [cookie("session", "old"), cookie("theme", "dark")]
    const changes = { set: [cookie("session", "new")], removed: [cookie("theme", "dark")] }
    expect(applyChanges(other, changes)).toEqual([cookie("session", "new")])
  })

  it("drops expired cookies and keeps session ones", () => {
    const now = 1_800_000_000_000
    const cookies = [
      cookie("gone", "1", { expires: now / 1000 - 1 }),
      cookie("later", "2", { expires: now / 1000 + 60 }),
      cookie("session", "3", { expires: -1 }),
    ]
    expect(unexpired(cookies, now).map((kept) => kept.name)).toEqual(["later", "session"])
  })
})
