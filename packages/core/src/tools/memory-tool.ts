/**
 * The memory tool: how the agent reads and writes its core documents.
 *
 * The same commands as Anthropic's memory tool, which current models are
 * trained to use well:
 *
 *   view         a document, or the list of documents
 *   create       a new document
 *   str_replace  replace a piece of text that appears exactly once
 *   insert       add lines after a line number
 *   delete       remove a document
 *   rename       move a document to another path
 *
 * Paths start with /memories/. Everything there is shared by all your agents,
 * except /memories/agent/, which is this agent's own. Every write becomes a
 * new version of the document, with the agent as its author.
 *
 * Uses:    tools/tool.ts, @app/memory (CoreDocsPart)
 * Used by: chat/context.ts (handed to every turn)
 * Built:   4.4
 */
import type { CoreDocsPart } from "@app/memory"
import type { ToolDef } from "./tool.ts"

/** The arguments the model sends: one command, with what that command needs. */
export type MemoryCommand =
  | { command: "view"; path: string; view_range?: [number, number] }
  | { command: "create"; path: string; file_text: string }
  | { command: "str_replace"; path: string; old_str: string; new_str: string }
  | { command: "insert"; path: string; insert_line: number; insert_text: string }
  | { command: "delete"; path: string }
  | { command: "rename"; old_path: string; new_path: string }

/** The memory tool over one user's core documents. */
export function createMemoryTool(_coreDocs: CoreDocsPart): ToolDef<MemoryCommand> {
  throw new Error("not built yet: 4.4")
}
