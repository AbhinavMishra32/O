/**
 * Where the browser's cookie jar is kept: on the server, encrypted. The
 * computer only ever holds it in memory.
 *
 *   welcome { cookies }        the server hands over the user's jar     → load() resolves
 *   save(cookies)              the jar changed                          → cookies { cookies } to the server
 *   a later welcome            (the line dropped and came back)          → the latest jar is sent again,
 *                                                                          in case a save was lost while it was down
 *
 * The browser handlers only see `CookieStore` (load, save); serve.ts plugs
 * this one into the connection.
 *
 * Uses:    @app/protocol (BrowserCookie)
 * Used by: serve.ts, handlers/browser.ts (as its CookieStore), apps/computer
 * Built:   5.6
 */
import type { BrowserCookie } from "@app/protocol"

/** What the browser needs to keep its cookies somewhere. */
export interface CookieStore {
  /** The saved jar. Waits until it's here. */
  load(): Promise<BrowserCookie[]>
  /** The whole jar, after it changed. */
  save(cookies: BrowserCookie[]): void
}

export class ServerCookies implements CookieStore {
  private saved: Promise<BrowserCookie[]>
  private resolveSaved: (cookies: BrowserCookie[]) => void = () => {}
  private loaded = false
  /** The newest jar we were asked to save, or null if none since we started. */
  private latest: BrowserCookie[] | null = null
  private sendToServer: ((cookies: BrowserCookie[]) => void) | null = null

  constructor() {
    this.saved = new Promise((resolve) => {
      this.resolveSaved = resolve
    })
  }

  load(): Promise<BrowserCookie[]> {
    return this.saved
  }

  save(cookies: BrowserCookie[]): void {
    this.latest = cookies
    this.sendToServer?.(cookies)
  }

  /** How to send the jar to the server (serve.ts gives it the connection). */
  connect(send: (cookies: BrowserCookie[]) => void): void {
    this.sendToServer = send
  }

  /** A welcome arrived, with the jar the server has. */
  received(cookies: BrowserCookie[]): void {
    if (!this.loaded) {
      this.loaded = true
      this.resolveSaved(cookies)
      return
    }
    // Reconnected: ours is newer than the server's.
    if (this.latest !== null) {
      this.sendToServer?.(this.latest)
    }
  }
}
