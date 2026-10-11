/**
 * files.*: read, write, edit and list files on the computer.
 *
 *   relative paths start at the computer's home (/workspace in the cloud)
 *   read     text files only, up to a size the model can take
 *   write    makes missing folders; replaces the whole file
 *   edit     oldText must appear exactly once, or nothing changes and it says why
 *   list     one folder, not recursive
 *
 * There's no folder fence here. On a cloud computer the VM is the wall; on
 * your Mac you approve every request before it gets this far.
 *
 * Uses:    handler.ts, node:fs/promises
 * Used by: serve.ts
 * Built:   5.5
 */
import type { Handler } from "../handler.ts"

export interface FileHandlers {
  "files.read": Handler<"files.read">
  "files.write": Handler<"files.write">
  "files.edit": Handler<"files.edit">
  "files.list": Handler<"files.list">
}

export function fileHandlers(_home: string): FileHandlers {
  const notBuilt = async (): Promise<never> => {
    throw new Error("not built yet: 5.5")
  }
  return {
    "files.read": notBuilt,
    "files.write": notBuilt,
    "files.edit": notBuilt,
    "files.list": notBuilt,
  }
}
