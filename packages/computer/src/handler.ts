/**
 * A handler does one method of the computer protocol on this computer.
 *
 *   const runShell: Handler<"shell.run"> = async ({ command }, call) => {
 *     …spawn it, call.chunk(output) as it comes, stop when call.signal aborts…
 *     return { exitCode: 0, killed: false }
 *   }
 *
 * Throwing a HandlerError answers the server with that message (and code);
 * anything else thrown answers "failed".
 *
 * Uses:    @app/protocol (ComputerMethods, ComputerError)
 * Used by: handlers/*, serve.ts
 * Built:   5.2
 */
import type { ComputerError, ComputerMethod, ComputerMethods } from "@app/protocol"

/** One request, as a handler sees it. */
export interface HandlerCall {
  /** Aborts when the server cancels (Stop) or the connection drops. */
  signal: AbortSignal
  /** Send output so far. */
  chunk(data: string): void
  /**
   * Bytes still waiting to go out to the server. A handler that streams a lot
   * (the live view) waits while the line is backed up, instead of queueing.
   */
  unsentBytes(): number
}

export type Handler<M extends ComputerMethod> = (
  params: ComputerMethods[M]["params"],
  call: HandlerCall,
) => Promise<ComputerMethods[M]["result"]>

/** Every method this computer answers. A computer without our browser leaves those out. */
export type Handlers = { [M in ComputerMethod]?: Handler<M> }

/** A failure the agent should read as is: "No such file: notes.md". */
export class HandlerError extends Error {
  readonly code: ComputerError["code"]

  constructor(message: string, code: ComputerError["code"] = "failed") {
    super(message)
    this.code = code
  }
}
