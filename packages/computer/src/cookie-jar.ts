/**
 * The shared cookie jar: what makes a sign-in in one agent's browser count
 * in every agent's browser.
 *
 *   const changes = changesBetween(before, after)   what one browser's cookies did since we last looked
 *   applyChanges(jar, changes)                     the jar (or another browser's list) catches up
 *
 * A cookie is the same cookie when its name, domain and path match, so
 * signing in (new cookie), staying signed in (changed value) and signing
 * out (cookie gone) all spread the same way.
 *
 * Plain functions over plain lists: no browser in here, so it's easy to test.
 *
 * Uses:    @app/protocol (BrowserCookie)
 * Used by: handlers/browser.ts
 * Built:   5.6
 */
import type { BrowserCookie } from "@app/protocol"

export interface CookieChanges {
  /** New, or different from before. */
  set: BrowserCookie[]
  /** There before, gone now (signed out, cleared, expired). */
  removed: BrowserCookie[]
}

/** What makes two cookies the same cookie. */
export function cookieKey(cookie: BrowserCookie): string {
  return `${cookie.name};${cookie.domain};${cookie.path}`
}

/** How a browser's cookies changed from `before` to `after`. */
export function changesBetween(before: BrowserCookie[], after: BrowserCookie[]): CookieChanges {
  const beforeByKey = byKey(before)
  const afterByKey = byKey(after)

  const set: BrowserCookie[] = []
  for (const [key, cookie] of afterByKey) {
    const old = beforeByKey.get(key)
    if (old === undefined || !sameCookie(old, cookie)) {
      set.push(cookie)
    }
  }

  const removed: BrowserCookie[] = []
  for (const [key, cookie] of beforeByKey) {
    if (!afterByKey.has(key)) {
      removed.push(cookie)
    }
  }

  return { set, removed }
}

export function hasChanges(changes: CookieChanges): boolean {
  return changes.set.length > 0 || changes.removed.length > 0
}

/** `cookies` with the changes made: a new list. */
export function applyChanges(cookies: BrowserCookie[], changes: CookieChanges): BrowserCookie[] {
  const result = byKey(cookies)
  for (const cookie of changes.set) {
    result.set(cookieKey(cookie), cookie)
  }
  for (const cookie of changes.removed) {
    result.delete(cookieKey(cookie))
  }
  return [...result.values()]
}

/** Drops cookies that have expired. Session cookies (expires -1) stay. */
export function unexpired(cookies: BrowserCookie[], now = Date.now()): BrowserCookie[] {
  const seconds = now / 1000
  const kept: BrowserCookie[] = []
  for (const cookie of cookies) {
    if (cookie.expires === -1 || cookie.expires > seconds) {
      kept.push(cookie)
    }
  }
  return kept
}

function byKey(cookies: BrowserCookie[]): Map<string, BrowserCookie> {
  const map = new Map<string, BrowserCookie>()
  for (const cookie of cookies) {
    map.set(cookieKey(cookie), cookie)
  }
  return map
}

function sameCookie(a: BrowserCookie, b: BrowserCookie): boolean {
  return (
    a.value === b.value &&
    a.expires === b.expires &&
    a.httpOnly === b.httpOnly &&
    a.secure === b.secure &&
    a.sameSite === b.sameSite
  )
}
