/**
 * The line to the server: one WebSocket that this computer opens and keeps
 * open.
 *
 *   connect (bearer token) → send hello → server sends welcome → requests …
 *   dropped → wait about 1 s, 2 s, 4 s … up to 30 s → connect again
 *   closed with COMPUTER_CLOSE_UNAUTHORIZED → the token is wrong: stop trying
 *
 * The computer always dials out, so it works behind NAT and firewalls: a
 * laptop on café wifi, a VM with no public address.
 *
 * The wait doubles each time so a server that's down isn't hammered, and is
 * a random point in the upper half of that, so a thousand computers that
 * lost the server together don't all come back in the same second. A
 * welcome resets it.
 *
 * Uses:    @app/protocol, ws (the WebSocket client: it can send the token as a header)
 * Used by: serve.ts
 * Built:   5.2
 */
import {
  COMPUTER_CLOSE_UNAUTHORIZED,
  type ComputerHello,
  type ComputerToServer,
  type ComputerWelcome,
  type ServerToComputer,
} from "@app/protocol"
import WebSocket from "ws"

export interface RetryTiming {
  /** The first wait, before it doubles. */
  firstMs: number
  /** The longest wait. */
  maxMs: number
}

export const DEFAULT_RETRY: RetryTiming = { firstMs: 1000, maxMs: 30_000 }

export interface ConnectionOptions {
  /** e.g. wss://o.example.com/api/computers/connect */
  url: string
  /** Sent as the bearer token: a cloud computer's own token, or your session on the desktop. */
  token: string
  hello: ComputerHello
  /** The server accepted the hello. */
  onWelcome(welcome: ComputerWelcome): void
  /** Every request and cancel the server sends. */
  onMessage(message: ServerToComputer): void
  /** The line dropped (or was closed). */
  onDisconnect(): void
  /** The server refused the token. It won't be tried again. */
  onRejected(): void
  retry?: RetryTiming
}

export class ServerConnection {
  private options: ConnectionOptions
  private retry: RetryTiming
  private socket: WebSocket | null = null
  /** How many times in a row connecting has failed. */
  private failures = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private stopped = false

  constructor(options: ConnectionOptions) {
    this.options = options
    this.retry = options.retry ?? DEFAULT_RETRY
  }

  /** Connects, and keeps reconnecting until close(). */
  start(): void {
    this.stopped = false
    this.connect()
  }

  /** Sends if the line is up. If it isn't, the server has already forgotten the request this was for. */
  send(message: ComputerToServer): void {
    if (this.socket !== null && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message))
    }
  }

  /** Bytes sent but still waiting to go out on the line: how backed up it is. */
  unsentBytes(): number {
    return this.socket?.bufferedAmount ?? 0
  }

  close(): void {
    this.stopped = true
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    this.socket?.close(1000)
  }

  private connect(): void {
    const socket = new WebSocket(this.options.url, {
      headers: { Authorization: `Bearer ${this.options.token}` },
    })
    this.socket = socket

    socket.addEventListener("open", () => {
      socket.send(JSON.stringify(this.options.hello))
    })
    socket.addEventListener("message", (event) => {
      this.receive(event.data)
    })
    socket.addEventListener("close", (event) => {
      this.dropped(socket, event.code)
    })
    // A failed connection also closes, and the close is what retries.
    socket.addEventListener("error", () => {})
  }

  private receive(data: unknown): void {
    if (typeof data !== "string") {
      return
    }
    let message: ServerToComputer
    try {
      message = JSON.parse(data)
    } catch {
      return
    }

    if (message.type === "welcome") {
      this.failures = 0
      this.options.onWelcome(message)
    } else {
      this.options.onMessage(message)
    }
  }

  private dropped(socket: WebSocket, code: number): void {
    // A socket we've already replaced.
    if (socket !== this.socket) {
      return
    }
    this.socket = null
    this.options.onDisconnect()

    if (this.stopped) {
      return
    }
    if (code === COMPUTER_CLOSE_UNAUTHORIZED) {
      this.stopped = true
      this.options.onRejected()
      return
    }

    const wait = retryDelay(this.failures, this.retry)
    this.failures++
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.connect()
    }, wait)
  }
}

/** How long to wait before the next try, after this many failures in a row. */
export function retryDelay(failures: number, retry: RetryTiming = DEFAULT_RETRY): number {
  const ceiling = Math.min(retry.maxMs, retry.firstMs * 2 ** failures)
  return ceiling / 2 + (Math.random() * ceiling) / 2
}
