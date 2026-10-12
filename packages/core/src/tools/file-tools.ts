/**
 * The file tools: read, write, edit and list files on the agent's cloud
 * computer.
 *
 *   read_file  { path }                       the text, with line numbers     "Reading notes.md" → "Read notes.md"
 *   write_file { path, content }              a new file, or the whole of one "Writing index.html" → "Wrote index.html"
 *   edit_file  { path, old_text, new_text }   one exact piece of text         "Editing app.ts" → "Edited app.ts"
 *   list_dir   { path? }                      one folder                      "Looking in site" → "Looked in site"
 *
 * Each always does the same kind of thing, so each writes its own words from
 * its path (4.2). Paths are relative to /workspace unless they start with /.
 *
 * Uses:    tools/cloud-computer.ts, tools/tool.ts, typebox
 * Used by: index.ts (when cloud computers are set up)
 * Built:   5.5
 */
import type { FileEntry } from "@app/protocol"
import { Type } from "typebox"
import { type CloudComputer, computerErrorResult } from "./cloud-computer.ts"
import type { ToolActivityText, ToolDef, ToolResult } from "./tool.ts"

/** The most of a file the model gets back in one read. */
export const MAX_READ_CHARS = 60_000

export interface ReadFileArgs {
  path: string
}

export interface WriteFileArgs {
  path: string
  content: string
}

export interface EditFileArgs {
  path: string
  old_text: string
  new_text: string
}

export interface ListDirArgs {
  path?: string
}

const PATH_HELP = "Relative to /workspace, or absolute (starting with /)."

export function createFileTools(computer: CloudComputer): ToolDef<unknown>[] {
  const readFile: ToolDef<ReadFileArgs> = {
    name: "read_file",
    description:
      "Read a text file on your cloud computer. It comes back with line numbers (for reference only: they aren't part of the file). Files over 1 MB can't be read whole: read parts with the shell (head, sed -n '100,200p').",
    params: Type.Object({ path: Type.String({ description: PATH_HELP }) }),
    risk: "read",
    activity: (args) => words("Reading", "Read", nameOf(args.path)),
    async run(args, context) {
      return answer(async () => {
        const { content } = await computer.request(context, "files.read", { path: args.path })
        return withLineNumbers(content)
      })
    },
  }

  const writeFile: ToolDef<WriteFileArgs> = {
    name: "write_file",
    description:
      "Write a whole file on your cloud computer: a new one, or replacing everything in one. Missing folders are made. To change part of a file, use edit_file.",
    params: Type.Object({
      path: Type.String({ description: PATH_HELP }),
      content: Type.String({ description: "Everything the file should contain." }),
    }),
    risk: "write",
    activity: (args) => words("Writing", "Wrote", nameOf(args.path)),
    async run(args, context) {
      return answer(async () => {
        const { bytes } = await computer.request(context, "files.write", {
          path: args.path,
          content: args.content,
        })
        return `Wrote ${args.path} (${bytes} bytes).`
      })
    },
  }

  const editFile: ToolDef<EditFileArgs> = {
    name: "edit_file",
    description:
      "Change part of a file on your cloud computer: old_text is replaced by new_text. old_text must appear exactly once, so copy it exactly (without line numbers) and include enough of the lines around it.",
    params: Type.Object({
      path: Type.String({ description: PATH_HELP }),
      old_text: Type.String({ description: "The exact text to replace. It must appear once in the file." }),
      new_text: Type.String({ description: "What replaces it. Empty to remove it." }),
    }),
    risk: "write",
    activity: (args) => words("Editing", "Edited", nameOf(args.path)),
    async run(args, context) {
      return answer(async () => {
        await computer.request(context, "files.edit", {
          path: args.path,
          oldText: args.old_text,
          newText: args.new_text,
        })
        return `Edited ${args.path}.`
      })
    },
  }

  const listDir: ToolDef<ListDirArgs> = {
    name: "list_dir",
    description:
      "List one folder on your cloud computer: its folders, then its files with their sizes. Not recursive.",
    params: Type.Object({
      path: Type.Optional(Type.String({ description: `${PATH_HELP} Leave it out for /workspace.` })),
    }),
    risk: "read",
    activity: (args) => words("Looking in", "Looked in", folderNameOf(args.path)),
    async run(args, context) {
      return answer(async () => {
        const { entries } = await computer.request(context, "files.list", { path: args.path ?? "." })
        return listing(entries)
      })
    },
  }

  return [readFile, writeFile, editFile, listDir]
}

/** Runs a file request; the computer's errors become errors the model reads. */
async function answer(work: () => Promise<string>): Promise<ToolResult> {
  try {
    return { text: await work() }
  } catch (error) {
    const failed = computerErrorResult(error)
    if (failed === null) {
      throw error
    }
    return failed
  }
}

function words(doing: string, done: string, what: string): ToolActivityText {
  return { activity: `${doing} ${what}`, activityDone: `${done} ${what}` }
}

/** "site/index.html" → "index.html" */
function nameOf(path: string): string {
  const parts = path.split("/").filter((part) => part !== "")
  return parts.at(-1) ?? path
}

/** A folder as the words say it: "site", or "the workspace" for /workspace itself. */
function folderNameOf(path: string | undefined): string {
  if (path === undefined || path === "" || path === "." || path === "/workspace") {
    return "the workspace"
  }
  return nameOf(path)
}

/** "     1\tline" for each line, cut at MAX_READ_CHARS. */
function withLineNumbers(content: string): string {
  if (content === "") {
    return "(empty file)"
  }
  const lines = content.split("\n")
  // A file ending in a newline doesn't have an empty last line.
  if (lines.at(-1) === "") {
    lines.pop()
  }

  let text = ""
  for (let index = 0; index < lines.length; index++) {
    const line = `${String(index + 1).padStart(6)}\t${lines[index]}\n`
    if (text.length + line.length > MAX_READ_CHARS) {
      text += `[… cut at line ${index}: read the rest with the shell, e.g. sed -n '${index + 1},${index + 500}p' …]\n`
      break
    }
    text += line
  }
  return text.trimEnd()
}

/** Folders first (with a slash), then files with their sizes. */
function listing(entries: FileEntry[]): string {
  if (entries.length === 0) {
    return "(empty folder)"
  }
  const lines: string[] = []
  for (const entry of entries) {
    if (entry.kind === "folder") {
      lines.push(`${entry.name}/`)
    } else if (entry.kind === "link") {
      lines.push(`${entry.name} (broken link)`)
    } else {
      lines.push(`${entry.name}  ${formatBytes(entry.bytes)}`)
    }
  }
  return lines.join("\n")
}

function formatBytes(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} B`
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1000).toFixed(1)} KB`
  }
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}
