/**
 * The line to the server: one WebSocket that this computer opens and keeps
 * open.
 *
 *   connect → send hello → wait for welcome → answer requests …
 *   dropped → wait 1 s, 2 s, 4 s … (up to 30 s, with jitter) → connect again
 *
 * The computer always dials out, so it works behind NAT and firewalls: a
 * laptop on café wifi, a VM with no public address. Requests that were
 * running when the line dropped are aborted; the server already told the
 * agent they failed.
 *
 * Uses:    @app/protocol (ComputerHello, ServerToComputer, ComputerToServer), the WebSocket built into Node
 * Used by: serve.ts
 * Built:   5.2
 */
import type { ComputerHello, ComputerToServer, ServerToComputer } from "@app/protocol"

export interface ConnectionOptions {
  /** e.g. wss://o.example.com/api/computers/connect */
  url: string
  /** Sent as the bearer token: a cloud computer's own token, or your session on the desktop. */
  token: string
  hello: ComputerHello
  /** Every message the server sends after welcome. */
  onMessage(message: ServerToComputer, send: (message: ComputerToServer) => void): void
  /** The line dropped: abort whatever was running. */
  onDisconnect(): void
}

export class ServerConnection {
  private options: ConnectionOptions

  constructor(options: ConnectionOptions) {
    this.options = options
  }

  /** Connects, and keeps reconnecting until close(). */
  start(): void {
    throw new Error(`not built yet: 5.2 (${this.options.url})`)
  }

  close(): void {
    throw new Error("not built yet: 5.2")
  }
}
