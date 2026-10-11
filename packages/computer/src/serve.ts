/**
 * Makes this machine a computer: connects to the server and answers its
 * requests with the handlers.
 *
 *   // on a cloud computer (apps/computer)
 *   serveComputer({ url, token, home: "/workspace", screen: true })
 *
 *   // in the desktop app, on your Mac
 *   serveComputer({ url, token, home: os.homedir(), screen: false, approve: askInTheApp })
 *
 * Each request goes: approve (if given) → its handler → chunks → one reply.
 * A cancel from the server aborts the handler's signal. `approve` is how the
 * desktop app asks you before every command; a refusal answers "denied".
 *
 * Uses:    connection.ts, handler.ts, handlers/*
 * Used by: apps/computer, apps/desktop
 * Built:   5.2 · handlers 5.5–5.6 · approve 5.8
 */
import type { ComputerRequest } from "@app/protocol"

export interface ServeOptions {
  url: string
  token: string
  /** Where relative paths start. */
  home: string
  /** Does this computer have a desktop for screens? */
  screen: boolean
  /** Asked before every request; false refuses it. Leave it out to allow everything (a cloud computer). */
  approve?(request: ComputerRequest): Promise<boolean>
}

export interface ServedComputer {
  /** Disconnects and stops answering. */
  close(): void
}

export function serveComputer(_options: ServeOptions): ServedComputer {
  throw new Error("not built yet: 5.2")
}
