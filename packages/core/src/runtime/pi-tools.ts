/**
 * Our tools as pi's tools.
 *
 * pi's agent loop runs tools itself: it validates the model's arguments
 * against the schema, calls execute(), and hands the result back to the
 * model. This turns one of our ToolDefs into pi's AgentTool, so nothing
 * outside the runtime folder knows pi's tool format.
 *
 *   our ToolDef                 pi's AgentTool
 *   name, description, params → name, description, parameters, label
 *   run(args, context)        → execute(toolCallId, args, signal, onUpdate)
 *   context.progress(text)    → onUpdate({ content: [{ type: "text", text }] })
 *   { text, isError }         → { content: [{ type: "text", text }], isError }
 *   { text, images }          → { content: [text, { type: "image", data, mimeType }…] }   the model sees it this run
 *
 * A tool that throws is reported to the model as an error, the same as one
 * that returns isError: pi catches it, and the model can try again.
 *
 * A call's words (4.2). A tool without its own `activity` gets two more
 * arguments, put first so the model writes them before anything else and
 * the app can show them while the rest is still streaming:
 *
 *   { "activity": "Finding your chat model files",
 *     "activity_done": "Found your chat model files",
 *     "command": "find . -name '*.ts' | xargs grep -l model" }
 *
 * They're only words for the app: they're taken out before run(), so the
 * tool never sees them.
 *
 * Uses:    tools/tool.ts, pi-agent-core (AgentTool), typebox
 * Used by: runtime/pi-runtime.ts
 * Built:   4.1 · activity arguments, progress 4.2 · images 5.6
 */
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core"
import { type TObject, Type } from "typebox"
import type { ToolContext, ToolDef } from "../tools/tool.ts"

/** The arguments the model writes a call's words in. */
export const ACTIVITY_ARGUMENT = "activity"
export const ACTIVITY_DONE_ARGUMENT = "activity_done"
export const ACTIVITY_ARGUMENTS = [ACTIVITY_ARGUMENT, ACTIVITY_DONE_ARGUMENT]

const ACTIVITY_DESCRIPTION =
  "Write this first. What this call is doing, for the person watching, in a few words, " +
  "present tense: 'Finding your chat model files', 'Checking the login form'."

const ACTIVITY_DONE_DESCRIPTION =
  "The same words once it has worked, past tense: 'Found your chat model files', 'Checked the login form'."

/** What goes to the app with a call, past the model (ToolResult.shown). */
export interface ToolDetails {
  shown: Record<string, unknown>
}

/** One of our tools, ready for pi's loop. `context` is this run's; pi adds the signal and the progress callback. */
export function toPiTool(
  tool: ToolDef<unknown>,
  context: Omit<ToolContext, "signal" | "progress" | "show">,
): AgentTool {
  return {
    name: tool.name,
    label: tool.name,
    description: tool.description,
    parameters: parametersFor(tool),

    async execute(_toolCallId, args, signal, onUpdate) {
      // pi always passes the run's signal; a fresh one only keeps the types honest.
      const toolSignal = signal ?? new AbortController().signal

      // pi turns each update into a tool_execution_update event, which
      // PiRuntime streams to the app.
      function progress(text: string) {
        if (onUpdate) {
          onUpdate({ content: [{ type: "text", text }], details: undefined })
        }
      }

      // pi's `details` are for the app: the model never gets them.
      function show(key: string, shown: unknown) {
        if (onUpdate) {
          onUpdate({ content: [], details: { shown: { [key]: shown } } })
        }
      }

      const result = await tool.run(withoutActivity(args), { ...context, signal: toolSignal, progress, show })

      const piResult: AgentToolResult<ToolDetails | undefined> = {
        content: [{ type: "text", text: result.text }],
        details: result.shown === undefined ? undefined : { shown: result.shown },
      }
      for (const image of result.images ?? []) {
        piResult.content.push({ type: "image", data: image.data, mimeType: image.mimeType })
      }
      if (result.isError) {
        piResult.isError = true
      }
      return piResult
    },
  }
}

/** Whether the model writes this tool's words (true), or the tool does. */
function modelWritesActivity(tool: ToolDef<unknown>): boolean {
  return tool.activity === undefined
}

/**
 * The schema the model sees: the tool's own, with the two words-arguments
 * in front when the model writes them. They're optional: a model that skips
 * them still gets its call run, just without the words.
 */
function parametersFor(tool: ToolDef<unknown>): TObject {
  if (!modelWritesActivity(tool)) {
    return tool.params
  }

  const properties = {
    [ACTIVITY_ARGUMENT]: Type.Optional(Type.String({ description: ACTIVITY_DESCRIPTION })),
    [ACTIVITY_DONE_ARGUMENT]: Type.Optional(Type.String({ description: ACTIVITY_DONE_DESCRIPTION })),
    ...tool.params.properties,
  }
  // The tool's schema with more properties: its other settings (required,
  // additionalProperties…) stay as they are.
  return { ...tool.params, properties }
}

/** The arguments without the words-arguments: what the tool itself gets, and what's saved. */
export function withoutActivity(args: unknown): unknown {
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    return args
  }

  const kept: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(args)) {
    if (!ACTIVITY_ARGUMENTS.includes(key)) {
      kept[key] = value
    }
  }
  return kept
}
