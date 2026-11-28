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
 * On a cloud computer every file is read and written as the `agent` user
 * (run-as.ts), so the agent can't read the program's files, and what it
 * makes is its own. That switch only holds for synchronous work, so these
 * use Node's sync file calls: each is quick, and capped (1 MB, 1000 entries).
 *
 * Mistakes the agent can fix come back as a HandlerError with words it can
 * act on: "No such file: notes.md", "This text appears 3 times in app.ts:
 * include more of the lines around it".
 *
 * Uses:    handler.ts, paths.ts, run-as.ts, node:fs
 * Used by: handlers/index.ts
 * Built:   5.5 · as the agent's user 5.6 · uploads 5.7
 */
import { mkdirSync, readdirSync, readFileSync, type Stats, statSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, join } from "node:path"
import type { FileEntry } from "@app/protocol"
import type { ReadUpload } from "../browser/agent-page.ts"
import { type Handler, HandlerError } from "../handler.ts"
import { resolvePath } from "../paths.ts"
import { asUser, type LinuxUser } from "../run-as.ts"

/** The most a read returns. Bigger files are read in parts with the shell (head, sed -n). */
export const MAX_READ_BYTES = 1_000_000

/** The biggest file the browser uploads. */
export const MAX_UPLOAD_BYTES = 50_000_000

/** The most entries a list returns. */
export const MAX_LIST_ENTRIES = 1000

export interface FileHandlers {
  "files.read": Handler<"files.read">
  "files.write": Handler<"files.write">
  "files.edit": Handler<"files.edit">
  "files.list": Handler<"files.list">
}

/** `runAs`: the user files are read and written as (the cloud computer's `agent`), or null for this program's. */
export function fileHandlers(home: string, runAs: LinuxUser | null = null): FileHandlers {
  return {
    "files.read": async ({ path }) => {
      const content = asUser(runAs, () => readText(resolvePath(home, path), path))
      return { content }
    },

    "files.write": async ({ path, content }) => {
      const full = resolvePath(home, path)
      asUser(runAs, () => {
        try {
          mkdirSync(dirname(full), { recursive: true })
          writeFileSync(full, content, "utf8")
        } catch (error) {
          throw fileError(error, path)
        }
      })
      return { bytes: Buffer.byteLength(content, "utf8") }
    },

    "files.edit": async ({ path, oldText, newText }) => {
      return asUser(runAs, () => editText(resolvePath(home, path), path, oldText, newText))
    },

    "files.list": async ({ path }) => {
      const entries = asUser(runAs, () => listFolder(resolvePath(home, path), path))
      return { entries }
    },
  }
}

/**
 * Reads the agent's files for the browser's uploads (setInputFiles), as the agent's user:
 * relative paths start at home, and what the agent can't read can't be uploaded.
 */
export function uploadReader(home: string, runAs: LinuxUser | null): ReadUpload {
  return (path) =>
    asUser(runAs, () => {
      const full = resolvePath(home, path)
      let info: Stats
      try {
        info = statSync(full)
      } catch (error) {
        throw fileError(error, path)
      }
      if (info.isDirectory()) {
        throw new HandlerError(`${path} is a folder: upload the files in it.`)
      }
      if (info.size > MAX_UPLOAD_BYTES) {
        throw new HandlerError(`${path} is ${Math.round(info.size / 1_000_000)} MB, too big to upload.`)
      }
      let buffer: Buffer
      try {
        buffer = readFileSync(full)
      } catch (error) {
        throw fileError(error, path)
      }
      return { name: basename(full), mimeType: mimeTypeOf(full), buffer }
    })
}

const MIME_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".odt": "application/vnd.oasis.opendocument.text",
  ".rtf": "application/rtf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".html": "text/html",
  ".json": "application/json",
  ".zip": "application/zip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
}

function mimeTypeOf(path: string): string {
  return MIME_TYPES[extname(path).toLowerCase()] ?? "application/octet-stream"
}

/** Replaces oldText, which must appear exactly once. */
function editText(full: string, shownPath: string, oldText: string, newText: string): { bytes: number } {
  const content = readText(full, shownPath)
  if (oldText === "") {
    throw new HandlerError("oldText can't be empty: give the text to replace.")
  }

  const times = content.split(oldText).length - 1
  if (times === 0) {
    throw new HandlerError(
      `This text isn't in ${shownPath}. Read the file and copy the lines exactly.`,
      "not_found",
    )
  }
  if (times > 1) {
    throw new HandlerError(
      `This text appears ${times} times in ${shownPath}: include more of the lines around it so it appears once.`,
    )
  }

  const edited = content.replace(oldText, () => newText)
  writeFileSync(full, edited, "utf8")
  return { bytes: Buffer.byteLength(edited, "utf8") }
}

/** One folder's entries, folders first. */
function listFolder(full: string, shownPath: string): FileEntry[] {
  let names: string[]
  try {
    names = readdirSync(full)
  } catch (error) {
    throw fileError(error, shownPath)
  }

  const folders: FileEntry[] = []
  const files: FileEntry[] = []
  for (const name of names.sort().slice(0, MAX_LIST_ENTRIES)) {
    const info = statOrNull(join(full, name))
    if (info === null) {
      // A link to nothing, or removed while listing.
      files.push({ name, kind: "link", bytes: 0 })
    } else if (info.isDirectory()) {
      folders.push({ name, kind: "folder", bytes: 0 })
    } else {
      files.push({ name, kind: "file", bytes: info.size })
    }
  }
  return [...folders, ...files]
}

/** A text file's content, or an error that says why it can't be read. */
function readText(full: string, shownPath: string): string {
  let info: Stats
  try {
    info = statSync(full)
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

  let bytes: Buffer
  try {
    bytes = readFileSync(full)
  } catch (error) {
    throw fileError(error, shownPath)
  }
  // A NUL byte early on means it isn't text.
  if (bytes.subarray(0, 8000).includes(0)) {
    throw new HandlerError(`${shownPath} isn't a text file.`)
  }
  return bytes.toString("utf8")
}

/** What's at this path, or null if nothing is (or it's a link to nothing). */
function statOrNull(full: string): Stats | null {
  try {
    return statSync(full)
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
