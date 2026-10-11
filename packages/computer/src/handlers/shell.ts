/**
 * shell.run: runs a command in the computer's shell and streams what it
 * prints.
 *
 *   bash -lc "<command>"   on Linux and macOS (zsh on macOS: the user's own shell)
 *   stdout and stderr      sent as chunks, in the order they come
 *   Stop                   SIGTERM, then SIGKILL if it hasn't gone in 2 s; the reply says killed
 *   timeout                the same as Stop
 *
 * Uses:    handler.ts, node:child_process
 * Used by: serve.ts
 * Built:   5.5
 */
import type { Handler } from "../handler.ts"

export function shellHandler(_home: string): Handler<"shell.run"> {
  return async () => {
    throw new Error("not built yet: 5.5")
  }
}
