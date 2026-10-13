/**
 * Every handler a computer has, from what it is.
 *
 *   // a cloud computer: shell, files and the browser; the agent's work runs as `agent`
 *   computerHandlers({ home: "/workspace", runAs: linuxUser("agent"), browser: { cookies } })
 *
 *   // your Mac: shell and files, as you
 *   computerHandlers({ home, runAs: null, browser: null })
 *
 * Uses:    shell.ts, files.ts, browser.ts, run-as.ts, server-cookies.ts
 * Used by: apps/computer, apps/desktop (5.8)
 * Built:   5.2 · runAs, the browser's cookies 5.6
 */
import type { Handlers } from "../handler.ts"
import type { LinuxUser } from "../run-as.ts"
import type { CookieStore } from "../server-cookies.ts"
import { browserHandlers } from "./browser.ts"
import { fileHandlers } from "./files.ts"
import { shellHandler } from "./shell.ts"

export interface HandlerOptions {
  /** Where relative paths start. */
  home: string
  /** The user the agent's commands and files run as (the cloud computer's `agent`). Null: this program's own. */
  runAs: LinuxUser | null
  /** On a computer with our browser: where its cookies are kept. Null: no browser. */
  browser: { cookies: CookieStore } | null
}

export function computerHandlers(options: HandlerOptions): Handlers {
  const handlers: Handlers = {
    "shell.run": shellHandler(options.home, options.runAs),
    ...fileHandlers(options.home, options.runAs),
  }
  if (options.browser !== null) {
    Object.assign(handlers, browserHandlers({ cookies: options.browser.cookies }))
  }
  return handlers
}
