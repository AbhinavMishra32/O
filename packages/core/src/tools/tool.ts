/**
 * Tools: what an agent can do besides talk.
 *
 * A tool is a name, a description the model reads to decide when to use it,
 * its arguments as a schema, how risky it is, and run(). The model fills in
 * the arguments; run() does the work and answers in text.
 *
 *   const result = await tool.run({ command: "view", path: "/memories/USER.md" }, context)
 *
 * Every call gets the context of who's calling, so a tool only ever reaches
 * its own user's things. Tools are ours; runtime/pi-tools.ts turns them into
 * pi's tools, so pi stays behind PiRuntime.
 *
 * Uses:    pi-ai (TSchema, TypeBox)
 * Used by: tools/memory-tool.ts, runtime/pi-tools.ts, chat/context.ts (from 4.1)
 * Built:   4.1
 */
import type { TSchema } from "@earendil-works/pi-ai"

/** Who's calling: tools only ever reach their own user's things. */
export interface ToolContext {
  userId: string
  agentId: string
  chatId: string
  runId: string
  /** Stop: a long tool should give up when this aborts. */
  signal: AbortSignal
}

export interface ToolResult {
  /** What the model reads back. */
  text: string
  /** The tool couldn't do it; `text` says why, and the model can try again. */
  isError?: boolean
}

/**
 * How risky a tool is. Sentinel (Phase 7) decides by it whether to allow,
 * ask you, or refuse.
 *
 *   read          only looks (view a document)
 *   write         changes your things (edit a document)
 *   outbound      reaches outside (send an email)
 *   destructive   can't be undone (delete files)
 */
export type ToolRisk = "read" | "write" | "outbound" | "destructive"

export interface ToolDef<Args> {
  /** e.g. "memory". What the model calls it by. */
  name: string
  /** What the model reads to decide when to use it. */
  description: string
  /** The arguments, as a TypeBox schema. */
  params: TSchema
  risk: ToolRisk
  run(args: Args, context: ToolContext): Promise<ToolResult>
}
