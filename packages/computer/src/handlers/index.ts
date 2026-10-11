/**
 * Every handler a computer has, from what it is.
 *
 *   computerHandlers({ home: "/workspace", screen: true })   a cloud computer: shell, files, screens
 *   computerHandlers({ home, screen: false })                your Mac: shell and files
 *
 * Uses:    shell.ts, files.ts, screen.ts
 * Used by: apps/computer, apps/desktop (5.8)
 * Built:   5.2
 */
import type { Handlers } from "../handler.ts"
import { fileHandlers } from "./files.ts"
import { screenHandlers } from "./screen.ts"
import { shellHandler } from "./shell.ts"

export interface HandlerOptions {
  /** Where relative paths start. */
  home: string
  /** Does this computer have a desktop for screens? */
  screen: boolean
}

export function computerHandlers(options: HandlerOptions): Handlers {
  const handlers: Handlers = {
    "shell.run": shellHandler(options.home),
    ...fileHandlers(options.home),
  }
  if (options.screen) {
    Object.assign(handlers, screenHandlers())
  }
  return handlers
}
