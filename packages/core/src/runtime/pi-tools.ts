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
 *   run(args, context)        → execute(toolCallId, args, signal)
 *   { text, isError }         → { content: [{ type: "text", text }], isError }
 *
 * A tool that throws is reported to the model as an error, the same as one
 * that returns isError: pi catches it, and the model can try again.
 *
 * Uses:    tools/tool.ts, pi-agent-core (AgentTool)
 * Used by: runtime/pi-runtime.ts
 * Built:   4.1
 */
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core"
import type { ToolContext, ToolDef } from "../tools/tool.ts"

/** One of our tools, ready for pi's loop. `context` is this run's; pi adds the signal. */
export function toPiTool(tool: ToolDef<unknown>, context: Omit<ToolContext, "signal">): AgentTool {
  return {
    name: tool.name,
    label: tool.name,
    description: tool.description,
    parameters: tool.params,

    async execute(_toolCallId, args, signal) {
      // pi always passes the run's signal; a fresh one only keeps the types honest.
      const toolSignal = signal ?? new AbortController().signal
      const result = await tool.run(args, { ...context, signal: toolSignal })

      const piResult: AgentToolResult<undefined> = {
        content: [{ type: "text", text: result.text }],
        details: undefined,
      }
      if (result.isError) {
        piResult.isError = true
      }
      return piResult
    },
  }
}
