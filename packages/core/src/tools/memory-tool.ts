/**
 * The memory tool: how the agent reads and writes its core documents.
 *
 * The same commands as Anthropic's memory tool, which current models are
 * trained to use well:
 *
 *   view         a document (with line numbers), or a folder (its documents)
 *   create       a new document
 *   str_replace  replace a piece of text that appears exactly once
 *   insert       add lines after a line number (0 = at the top)
 *   delete       remove a document (its history stays; you can restore it)
 *   rename       move a document to another path
 *
 *   memory({ command: "str_replace", path: "/memories/USER.md",
 *            old_str: "- Short answers.", new_str: "- Very short answers." })
 *   → "Updated /memories/USER.md (version 4)."      shown as "Updating USER.md" → "Updated USER.md"
 *
 * Paths start with /memories/. Everything there is shared by all your agents,
 * except /memories/agent/, which is this agent's own. Every write is a new
 * version of the document, made by this agent in this run, so its history
 * links back to the chat.
 *
 * A mistake (a missing document, text that appears twice) comes back to the
 * model as an error it can read and fix, not as a failed run.
 *
 * Uses:    tools/tool.ts, @app/memory (CoreDocsPart and its errors), typebox
 * Used by: index.ts (handed to every turn when memory is on)
 * Built:   4.4
 */
import {
  type CoreDocsPart,
  DocumentConflictError,
  DocumentNotFoundError,
  InvalidDocumentError,
  MEMORY_ROOT,
} from "@app/memory"
import { Type } from "typebox"
import type { ToolActivityText, ToolContext, ToolDef, ToolResult } from "./tool.ts"

/**
 * The arguments, as the model sends them: one command, with what that
 * command needs. Every field but `command` is optional in the schema (it's
 * Anthropic's flat shape), so run() checks each command has its own.
 */
export interface MemoryArgs {
  command: "view" | "create" | "str_replace" | "insert" | "delete" | "rename"
  path?: string
  /** view: [first line, last line], 1-based; -1 as the last means to the end. */
  view_range?: number[]
  file_text?: string
  old_str?: string
  new_str?: string
  insert_line?: number
  insert_text?: string
  old_path?: string
  new_path?: string
}

const DESCRIPTION = `Your long-term memory: Markdown documents under /memories/ that last between conversations. Your instructions show every document you have: the main ones in full, the others by path. So don't view a document that's already shown, and one that isn't listed doesn't exist yet: create it.

Save what will help later: who the person is and how they like things, what they're working towards, their projects, the people who matter to them, and corrections to what you had wrong. Don't save passwords, keys or other secrets, or what only matters to this conversation.

Where things go:
- /memories/USER.md: who they are and how they like things
- /memories/GOALS.md: what they're working towards
- /memories/PROJECTS.md: what they're working on
- /memories/PEOPLE/<Name>.md: one document per person
- /memories/agent/AGENT.md and anything else under /memories/agent/: your own notes, only you see them
Everything outside /memories/agent/ is shared with the person's other agents.

Keep documents short and current: change what's wrong instead of adding to it. In USER.md keep these sections: ## Facts, ## Preferences, ## Inferences (your guesses, each with how sure you are and why), ## Goals. Never write a guess as a fact.

Commands: view (a document, or a folder to list it), create, str_replace (old_str must appear exactly once), insert (after insert_line; 0 is the top), delete, rename.`

export function createMemoryTool(coreDocs: CoreDocsPart): ToolDef<MemoryArgs> {
  return {
    name: "memory",
    description: DESCRIPTION,
    params: Type.Object({
      command: Type.Union(
        [
          Type.Literal("view"),
          Type.Literal("create"),
          Type.Literal("str_replace"),
          Type.Literal("insert"),
          Type.Literal("delete"),
          Type.Literal("rename"),
        ],
        { description: "What to do." },
      ),
      path: Type.Optional(
        Type.String({ description: "The document or folder, e.g. /memories/USER.md. Not for rename." }),
      ),
      view_range: Type.Optional(
        Type.Array(Type.Integer(), {
          minItems: 2,
          maxItems: 2,
          description: "view only: [first line, last line], 1-based. -1 as the last line means to the end.",
        }),
      ),
      file_text: Type.Optional(Type.String({ description: "create: the whole document." })),
      old_str: Type.Optional(
        Type.String({ description: "str_replace: the text to replace. It must appear exactly once." }),
      ),
      new_str: Type.Optional(
        Type.String({ description: "str_replace: what replaces it. Empty to remove it." }),
      ),
      insert_line: Type.Optional(
        Type.Integer({ minimum: 0, description: "insert: the line to insert after. 0 is the top." }),
      ),
      insert_text: Type.Optional(Type.String({ description: "insert: the lines to insert." })),
      old_path: Type.Optional(Type.String({ description: "rename: where the document is." })),
      new_path: Type.Optional(Type.String({ description: "rename: where it goes." })),
    }),
    risk: "write",

    activity(args) {
      return wordsFor(args)
    },

    async run(args, context) {
      try {
        return await runCommand(coreDocs, args, context)
      } catch (error) {
        // The model's mistakes come back as errors it reads; anything else is a bug.
        if (
          error instanceof DocumentNotFoundError ||
          error instanceof InvalidDocumentError ||
          error instanceof DocumentConflictError
        ) {
          return { text: error.message, isError: true }
        }
        throw error
      }
    },
  }
}

async function runCommand(
  coreDocs: CoreDocsPart,
  args: MemoryArgs,
  context: ToolContext,
): Promise<ToolResult> {
  const scope = { userId: context.userId, agentId: context.agentId }
  // Who made the change, and in which run: the history links back to this chat.
  const change = { agentId: context.agentId, runId: context.runId }

  switch (args.command) {
    case "view": {
      const path = required(args.path, "path")
      return { text: await view(coreDocs, scope, path, args.view_range) }
    }

    case "create": {
      const path = required(args.path, "path")
      await coreDocs.create(scope, path, required(args.file_text, "file_text"), change)
      return { text: `Created ${path}.` }
    }

    case "str_replace": {
      const path = required(args.path, "path")
      const oldText = required(args.old_str, "old_str")
      await coreDocs.strReplace(scope, path, oldText, args.new_str ?? "", change)
      return { text: `Updated ${path} (version ${(await coreDocs.view(scope, path)).version}).` }
    }

    case "insert": {
      const path = required(args.path, "path")
      const line = required(args.insert_line, "insert_line")
      await coreDocs.insert(scope, path, line, required(args.insert_text, "insert_text"), change)
      return { text: `Updated ${path} (version ${(await coreDocs.view(scope, path)).version}).` }
    }

    case "delete": {
      const path = required(args.path, "path")
      await coreDocs.delete(scope, path, change)
      return { text: `Deleted ${path}.` }
    }

    case "rename": {
      const from = required(args.old_path, "old_path")
      const to = required(args.new_path, "new_path")
      await coreDocs.rename(scope, from, to, change)
      return { text: `Moved ${from} to ${to}.` }
    }
  }
}

/** A document with line numbers, or a folder's documents with their sizes. */
async function view(
  coreDocs: CoreDocsPart,
  scope: { userId: string; agentId: string },
  path: string,
  range: number[] | undefined,
): Promise<string> {
  const folder = path.endsWith("/") ? path : `${path}/`
  const inFolder = (await coreDocs.list(scope)).filter((document) => document.path.startsWith(folder))

  // A folder: /memories, /memories/PEOPLE…
  if (MEMORY_ROOT.startsWith(folder) || inFolder.length > 0) {
    if (inFolder.length === 0) {
      return `${path} is empty.`
    }
    const lines = [`The documents in ${path}:`]
    for (const document of inFolder) {
      lines.push(`- ${document.path} (${document.bytes} bytes)`)
    }
    return lines.join("\n")
  }

  // A document. One that isn't there yet isn't a mistake: memory starts empty.
  let content: string
  try {
    content = (await coreDocs.view(scope, path)).content
  } catch (error) {
    if (error instanceof DocumentNotFoundError) {
      return `${path} doesn't exist yet. Use create to start it.`
    }
    throw error
  }
  const lines = content.split("\n")
  let first = 1
  let last = lines.length
  if (range) {
    first = Math.max(1, range[0] ?? 1)
    const end = range[1] ?? -1
    if (end !== -1) {
      last = Math.min(lines.length, end)
    }
  }

  const numbered = [`${path}, lines ${first} to ${last} of ${lines.length}:`]
  for (let number = first; number <= last; number++) {
    numbered.push(`${String(number).padStart(6)}\t${lines[number - 1]}`)
  }
  return numbered.join("\n")
}

/** What a call is doing, in words: "Updating USER.md" → "Updated USER.md". */
function wordsFor(args: MemoryArgs): ToolActivityText {
  // While the call is still being written, the document may not be known yet.
  const using = { activity: "Using memory", activityDone: "Used memory" }
  if (args.command === "rename" && (args.old_path === undefined || args.new_path === undefined)) {
    return using
  }
  if (args.command !== "rename" && args.path === undefined) {
    return using
  }
  const name = shortName(args.path ?? args.old_path)

  switch (args.command) {
    case "view":
      if (!looksLikeDocument(args.path ?? "")) {
        return { activity: "Looking through memory", activityDone: "Looked through memory" }
      }
      return { activity: `Reading ${name}`, activityDone: `Read ${name}` }
    case "create":
      return { activity: `Saving ${name}`, activityDone: `Saved ${name}` }
    case "str_replace":
    case "insert":
      return { activity: `Updating ${name}`, activityDone: `Updated ${name}` }
    case "delete":
      return { activity: `Deleting ${name}`, activityDone: `Deleted ${name}` }
    case "rename":
      return {
        activity: `Moving ${name} to ${shortName(args.new_path)}`,
        activityDone: `Moved ${name} to ${shortName(args.new_path)}`,
      }
    default:
      return using
  }
}

/** "/memories/USER.md" is a document, "/memories/PEOPLE" a folder: documents have a dot in their name. */
function looksLikeDocument(path: string): boolean {
  const name = path.split("/").at(-1) ?? ""
  return name.includes(".")
}

/** "/memories/PEOPLE/Sam.md" → "PEOPLE/Sam.md": how a document reads in the app. */
function shortName(path: string | undefined): string {
  if (path === undefined) {
    return "memory"
  }
  if (path.startsWith(MEMORY_ROOT)) {
    return path.slice(MEMORY_ROOT.length)
  }
  return path
}

/** A field this command needs, or an error the model reads. */
function required<T>(value: T | undefined, field: string): T {
  if (value === undefined) {
    throw new InvalidDocumentError(`This command needs ${field}.`)
  }
  return value
}
