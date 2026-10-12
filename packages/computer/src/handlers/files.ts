/**
 * files.*: read, write, edit and list files on the computer.
 *
 *   files.read  { path }                    → { content }     text only, up to 1 MB
 *   files.write { path, content }           → { bytes }       makes missing folders; replaces the file
 *   files.edit  { path, oldText, newText }  → { bytes }       oldText must appear exactly once
 *   files.list  { path }                    → { entries }     one folder, folders first, up to 1000
 *
 * Relative paths start at the computer's home (/workspace in the cloud).
 *
 * Mistakes the agent can fix come back as a HandlerError with words it can
 * act on: "No such file: notes.md", "This text appears 3 times in app.ts:
 * include more of the lines around it".
 *
 * Uses:    handler.ts, paths.ts, node:fs/promises
 * Used by: handlers/index.ts
 * Built:   5.5
 */
import type { Stats } from "node:fs"
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { FileEntry } from "@app/protocol"
import { type Handler, HandlerError } from "../handler.ts"
import { resolvePath } from "../paths.ts"

/** The most a read returns. Bigger files are read in parts with the shell (head, sed -n). */
export const MAX_READ_BYTES = 1_000_000

/** The most entries a list returns. */
export const MAX_LIST_ENTRIES = 1000

export interface FileHandlers {
  "files.read": Handler<"files.read">
  "files.write": Handler<"files.write">
  "files.edit": Handler<"files.edit">
  "files.list": Handler<"files.list">
}

export function fileHandlers(home: string): FileHandlers {
  return {
    "files.read": async ({ path }) => {
      const content = await readText(resolvePath(home, path), path)
      return { content }
    },

    "files.write": async ({ path, content }) => {
      const full = resolvePath(home, path)
      try {
        await mkdir(dirname(full), { recursive: true })
        await writeFile(full, content, "utf8")
      } catch (error) {
        throw fileError(error, path)
      }
      return { bytes: Buffer.byteLength(content, "utf8") }
    },

    "files.edit": async ({ path, oldText, newText }) => {
      const full = resolvePath(home, path)
      const content = await readText(full, path)
      if (oldText === "") {
        throw new HandlerError("oldText can't be empty: give the text to replace.")
      }

      const times = content.split(oldText).length - 1
      if (times === 0) {
        throw new HandlerError(
          `This text isn't in ${path}. Read the file and copy the lines exactly.`,
          "not_found",
        )
      }
      if (times > 1) {
        throw new HandlerError(
          `This text appears ${times} times in ${path}: include more of the lines around it so it appears once.`,
        )
      }

      const edited = content.replace(oldText, () => newText)
      await writeFile(full, edited, "utf8")
      return { bytes: Buffer.byteLength(edited, "utf8") }
    },

    "files.list": async ({ path }) => {
      const full = resolvePath(home, path)
      let names: string[]
      try {
        names = await readdir(full)
      } catch (error) {
        throw fileError(error, path)
      }

      const folders: FileEntry[] = []
      const files: FileEntry[] = []
      for (const name of names.sort().slice(0, MAX_LIST_ENTRIES)) {
        const info = await statOrNull(join(full, name))
        if (info === null) {
          // A link to nothing, or removed while listing.
          files.push({ name, kind: "link", bytes: 0 })
        } else if (info.isDirectory()) {
          folders.push({ name, kind: "folder", bytes: 0 })
        } else {
          files.push({ name, kind: "file", bytes: info.size })
        }
      }
      return { entries: [...folders, ...files] }
    },
  }
}

/** A text file's content, or an error that says why it can't be read. */
async function readText(full: string, shownPath: string): Promise<string> {
  let info: Stats
  try {
    info = await stat(full)
  } catch (error) {
    throw fileError(error, shownPath)
  }
  if (info.isDirectory()) {
    throw new HandlerError(`${shownPath} is a folder. List it instead.`)
  }
  if (info.size > MAX_READ_BYTES) {
    throw new HandlerError(
      `${shownPath} is ${Math.round(info.size / 1000)} KB, too big to read whole. Read parts of it with the shell (head, tail, sed -n '100,200p').`,
    )
  }

  const bytes = await readFile(full)
  // A NUL byte early on means it isn't text.
  if (bytes.subarray(0, 8000).includes(0)) {
    throw new HandlerError(`${shownPath} isn't a text file.`)
  }
  return bytes.toString("utf8")
}

/** What's at this path, or null if nothing is (or it's a link to nothing). */
async function statOrNull(full: string): Promise<Stats | null> {
  try {
    return await stat(full)
  } catch {
    return null
  }
}

/** Node's file errors, in words the agent can act on. */
function fileError(error: unknown, shownPath: string): Error {
  const code = (error as NodeJS.ErrnoException).code
  if (code === "ENOENT") {
    return new HandlerError(`No such file or folder: ${shownPath}`, "not_found")
  }
  if (code === "EACCES" || code === "EPERM") {
    return new HandlerError(`Not allowed: ${shownPath}.`, "denied")
  }
  if (code === "EISDIR") {
    return new HandlerError(`${shownPath} is a folder.`)
  }
  if (code === "ENOTDIR") {
    return new HandlerError(`${shownPath} isn't a folder.`)
  }
  return error instanceof Error ? error : new Error(String(error))
}
