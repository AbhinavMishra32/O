/**
 * Every handler a computer has, from what it is.
 *
 *   // a cloud computer: shell, files and the browser; the agent's work runs as `agent`
 *   computerHandlers({ home: "/workspace", runAs: linuxUser("agent"), browser: { cookies } })
 *
 *   // only a browser, on this machine (apps/computer/src/local.ts): no shell, no files
 *   computerHandlers({ home, runAs: null, shellAndFiles: false, browser: { cookies, executablePath } })
 *
 *   // your Mac: shell and files, as you
 *   computerHandlers({ home, runAs: null, browser: null })
 *
 * Uses:    shell.ts, files.ts, browser.ts, run-as.ts, server-cookies.ts
 * Used by: apps/computer, apps/desktop (5.8)
 * Built:   5.2 · runAs, the browser's cookies 5.6 · only a browser, uploads 5.7
 */
import type { Handlers } from "../handler.ts"
import type { LinuxUser } from "../run-as.ts"
import type { CookieStore } from "../server-cookies.ts"
import { browserHandlers } from "./browser.ts"
import { fileHandlers, uploadReader } from "./files.ts"
import { shellHandler } from "./shell.ts"

export interface HandlerOptions {
  /** Where relative paths start. */
  home: string
  /** The user the agent's commands and files run as (the cloud computer's `agent`). Null: this program's own. */
  runAs: LinuxUser | null
  /** The agent's commands and files. False: a computer with only the browser. Default true. */
  shellAndFiles?: boolean
  /**
   * On a computer with our browser: where its cookies are kept, and the browser to start
   * (browser/find-browser.ts; unset: the image's own). Null: no browser.
   */
  browser: { cookies: CookieStore; executablePath?: string } | null
}

/** A computer's handlers, and how to close what they hold. */
export interface ComputerHandlers {
  handlers: Handlers
  /** Closes the browser, if there is one. Requests after this fail. */
  close(): Promise<void>
}

export function computerHandlers(options: HandlerOptions): ComputerHandlers {
  const withFiles = options.shellAndFiles !== false
  const handlers: Handlers = {}
  if (withFiles) {
    handlers["shell.run"] = shellHandler(options.home, options.runAs)
    Object.assign(handlers, fileHandlers(options.home, options.runAs))
  }
  if (options.browser === null) {
    return { handlers, close: async () => {} }
  }
  const browser = browserHandlers({
    ...options.browser,
    // Uploads come from the agent's files, when this computer has them.
    readUpload: withFiles ? uploadReader(options.home, options.runAs) : undefined,
  })
  Object.assign(handlers, browser.handlers)
  return { handlers, close: browser.close }
}
