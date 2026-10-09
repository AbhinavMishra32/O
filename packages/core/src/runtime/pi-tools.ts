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
 * Uses:    tools/tool.ts, pi-agent-core (AgentTool)
 * Used by: runtime/pi-runtime.ts
 * Built:   4.1
 */
import type { AgentTool } from "@earendil-works/pi-agent-core"
import type { ToolContext, ToolDef } from "../tools/tool.ts"

/** One of our tools, ready for pi's loop. `context` is this run's; pi adds the signal. */
export function toPiTool(_tool: ToolDef<unknown>, _context: Omit<ToolContext, "signal">): AgentTool {
  throw new Error("not built yet: 4.1")
}
