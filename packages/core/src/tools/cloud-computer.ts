/**
 * How a tool reaches the agent's cloud computer: start it if it has to, then
 * send the request through the hub.
 *
 *   const { result } = await computer.request(context, "files.read", { path: "notes.md" })
 *
 * Stop goes through too: the turn's signal cancels the request on the
 * computer (5.3). And anything that goes wrong in a way the agent should
 * hear about (the computer is off, the file isn't there, the request was
 * stopped) comes back as a tool error it can read, not as a failed run.
 *
 * Desktops join in 5.8, when a tool can name one.
 *
 * Uses:    computers/cloud-machines.ts, computers/hub.ts, tools/tool.ts
 * Used by: tools/shell-tool.ts, tools/file-tools.ts
 * Built:   5.5
 */
import type { ComputerMethod, ComputerMethods } from "@app/protocol"
import type { CloudMachines } from "../computers/cloud-machines.ts"
import { type ComputerHub, ComputerRequestError } from "../computers/hub.ts"
import { InvalidRequestError } from "../errors.ts"
import type { ToolContext, ToolResult } from "./tool.ts"

export class CloudComputer {
  private machines: CloudMachines
  private hub: ComputerHub

  constructor(machines: CloudMachines, hub: ComputerHub) {
    this.machines = machines
    this.hub = hub
  }

  /** Starts the user's cloud computer if it's off, then runs the request on it. */
  async request<M extends ComputerMethod>(
    context: ToolContext,
    method: M,
    params: ComputerMethods[M]["params"],
    onChunk?: (data: string) => void,
  ): Promise<ComputerMethods[M]["result"]> {
    const computer = await this.machines.ensureRunning(context.userId)
    return this.hub.request(context.userId, computer.id, method, params, { signal: context.signal, onChunk })
  }
}

/**
 * A failure the agent should read and work around, as a tool result. Null
 * for anything else: that's a bug, and it fails the tool call.
 */
export function computerErrorResult(error: unknown): ToolResult | null {
  if (error instanceof ComputerRequestError) {
    return { text: error.message, isError: true }
  }
  if (error instanceof InvalidRequestError) {
    return { text: error.message, isError: true }
  }
  return null
}
