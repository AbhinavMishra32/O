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
 * Every call is shown in words that change once it's done (4.2):
 *
 *   while it runs   "Finding your chat model files"
 *   once it worked  "Found your chat model files"
 *
 * A tool that always does the same kind of thing writes them itself, from its
 * arguments (`activity`). Any other tool (a shell, a browser, a REPL) leaves
 * them to the model: it gets two extra arguments to write them in, first, so
 * they stream before anything else (runtime/pi-tools.ts).
 *
 * A tool that takes a while can show what it has so far while it runs, with
 * `context.progress(text)`: the whole text each time. Only the final result
 * goes back to the model.
 *
 *   context.progress("10")
 *   context.progress("10\n9")
 *   return { text: "10\n9\n…\n1\nDone." }
 *
 * Uses:    typebox (TObject)
 * Used by: tools/memory-tool.ts, runtime/pi-tools.ts, runtime/pi-runtime.ts, chat/context.ts
 * Built:   4.1 · activity, progress 4.2 · image 5.6
 */
import type { TObject } from "typebox"

/** Who's calling: tools only ever reach their own user's things. */
export interface ToolContext {
  userId: string
  agentId: string
  chatId: string
  runId: string
  /** Stop: a long tool should give up when this aborts. */
  signal: AbortSignal
  /** Show what the tool has so far, live, while it runs: the whole text each time. The model never sees it. */
  progress(text: string): void
  /** Show the person something about the call besides text, live. The same key again replaces it (see ToolResult.shown). */
  show(key: string, shown: unknown): void
}

export interface ToolResult {
  /** What the model reads back. */
  text: string
  /** The tool couldn't do it; `text` says why, and the model can try again. */
  isError?: boolean
  /**
   * Pictures for the model to look at, such as screenshots (5.6). The model
   * sees them during this run only: the saved message keeps the text, so
   * screenshots don't pile up in the database or in later turns.
   */
  images?: ToolImage[]
  /**
   * What the app shows with the call besides its text, kept with the saved message (the browser: what it touched).
   * The model never sees it. Any JSON; the app knows what each tool's means.
   */
  shown?: Record<string, unknown>
}

export interface ToolImage {
  /** Base64. */
  data: string
  mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif"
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

/** A call in words: while it runs, and once it worked. */
export interface ToolActivityText {
  /** "Updating USER.md" */
  activity: string
  /** "Updated USER.md" */
  activityDone: string
}

export interface ToolDef<Args> {
  /** e.g. "memory". What the model calls it by. */
  name: string
  /** What the model reads to decide when to use it. */
  description: string
  /** The arguments, as a TypeBox object schema. */
  params: TObject
  risk: ToolRisk
  /**
   * The call in words, from its arguments, for a tool that always does the
   * same kind of thing: ({ path }) → "Reading USER.md" / "Read USER.md".
   * Leave it out and the model writes them instead.
   */
  activity?(args: Args): ToolActivityText
  run(args: Args, context: ToolContext): Promise<ToolResult>
}
