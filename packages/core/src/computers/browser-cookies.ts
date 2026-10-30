/**
 * A user's browser sign-ins: the cookie jar all their agents' browsers share.
 *
 *   browserCookies.load("alice")              → the cookies (empty if none yet)
 *   browserCookies.save("alice", cookies)     the computer's jar changed: keep all of it
 *
 * The computer gets the jar in welcome and sends it back whenever it
 * changes (apps/server/computer-socket.ts). Here it's one row per user,
 * encrypted with the server's key, so a leaked database or backup doesn't
 * give anyone your sessions. Agents never see it: not here, not on the
 * computer.
 *
 * Uses:    @app/db (browser_cookies), vault/cipher.ts
 * Used by: index.ts (core.browserCookies), apps/server/computer-socket.ts
 * Built:   5.6
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import type { BrowserCookie } from "@app/protocol"
import { eq } from "drizzle-orm"
import type { Cipher } from "../vault/cipher.ts"

const table = schema.browserCookies

/** A jar bigger than this is cut, oldest-set first. Browsers keep a few thousand at most. */
export const MAX_COOKIES = 5000

export class BrowserCookieService {
  private db: DB
  private cipher: Cipher

  constructor(db: DB, cipher: Cipher) {
    this.db = db
    this.cipher = cipher
  }

  async load(userId: string): Promise<BrowserCookie[]> {
    const row = (await this.db.select().from(table).where(eq(table.userId, userId)).limit(1))[0]
    if (row === undefined) {
      return []
    }
    return JSON.parse(this.cipher.decrypt(row.cookies))
  }

  async save(userId: string, cookies: BrowserCookie[]): Promise<void> {
    const kept = cookies.slice(-MAX_COOKIES)
    const encrypted = this.cipher.encrypt(JSON.stringify(kept))
    await this.db
      .insert(table)
      .values({ userId, cookies: encrypted, updatedAt: new Date() })
      .onConflictDoUpdate({ target: table.userId, set: { cookies: encrypted, updatedAt: new Date() } })
  }

  /** Signs every agent out of everything. */
  async clear(userId: string): Promise<void> {
    await this.db.delete(table).where(eq(table.userId, userId))
  }
}
