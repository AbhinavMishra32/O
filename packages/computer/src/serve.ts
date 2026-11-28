/**
 * Makes this machine a computer: connects to the server and answers its
 * requests with handlers.
 *
 *   // on a cloud computer (apps/computer)
 *   const cookies = new ServerCookies()
 *   serveComputer({ url, token, home, cookies, handlers: computerHandlers({ home, runAs: agent, browser: { cookies } }).handlers })
 *
 *   // in the desktop app on your Mac (5.8)
 *   serveComputer({ url, token, home, handlers: computerHandlers({ home, runAs: null, browser: null }).handlers, approve: askInTheApp })
 *
 * Each request:
 *
 *   request { id: 7, method: "shell.run" }
 *     → no handler for it?   reply error "unsupported"
 *     → approve says no?     reply error "denied"
 *     → its handler          chunks as output comes, then one reply (result or error)
 *   cancel { id: 7 }         aborts that handler's signal; it replies "cancelled"
 *   the line drops           aborts everything running
 *   welcome { cookies }      the browser's cookie jar (server-cookies.ts); its changes go back as cookies { … }
 *
 * What the computer can do (its capabilities, in hello) comes from which
 * handlers it was given, so the two can't disagree.
 *
 * Uses:    connection.ts, handler.ts, server-cookies.ts, @app/protocol
 * Used by: apps/computer, apps/desktop (5.8)
 * Built:   5.2 · cookies 5.6
 */
import { hostname } from "node:os"
import {
  COMPUTER_PROTOCOL_VERSION,
  type ComputerCapability,
  type ComputerError,
  type ComputerHello,
  type ComputerMethod,
  type ComputerMethods,
  type ComputerRequest,
  type ComputerWelcome,
} from "@app/protocol"
import { type RetryTiming, ServerConnection } from "./connection.ts"
import { type Handler, HandlerError, type Handlers } from "./handler.ts"
import type { ServerCookies } from "./server-cookies.ts"

export interface ServeOptions {
  url: string
  token: string
  /** Where relative paths start. Said in hello. */
  home: string
  handlers: Handlers
  /** The browser's cookie jar, on a computer with our browser. */
  cookies?: ServerCookies
  /** Asked before every request; false refuses it. Leave it out to allow everything (a cloud computer). */
  approve?(request: ComputerRequest): Promise<boolean>
  /** Told when the line comes up, drops, or the token is refused: for logs and the desktop app's status. */
  onStatus?(status: ComputerStatus, welcome?: ComputerWelcome): void
  retry?: RetryTiming
}

export type ComputerStatus = "connected" | "disconnected" | "rejected"

export interface ServedComputer {
  /** Disconnects and stops answering. */
  close(): void
}

export function serveComputer(options: ServeOptions): ServedComputer {
  /** The requests running now, by id, to cancel them. */
  const running = new Map<number, AbortController>()

  const connection = new ServerConnection({
    url: options.url,
    token: options.token,
    hello: helloFor(options.home, options.handlers),
    retry: options.retry,
    onWelcome: (welcome) => {
      options.cookies?.received(welcome.cookies ?? [])
      options.onStatus?.("connected", welcome)
    },
    onMessage: (message) => {
      if (message.type === "request") {
        void answer(message)
      } else if (message.type === "cancel") {
        running.get(message.id)?.abort()
      }
    },
    onDisconnect: () => {
      // The server has forgotten these: stop them.
      for (const controller of running.values()) {
        controller.abort()
      }
      running.clear()
      options.onStatus?.("disconnected")
    },
    onRejected: () => options.onStatus?.("rejected"),
  })

  async function answer(request: ComputerRequest): Promise<void> {
    const controller = new AbortController()
    running.set(request.id, controller)
    try {
      const result = await run(request, controller.signal)
      connection.send({ type: "reply", id: request.id, result })
    } catch (error) {
      connection.send({ type: "reply", id: request.id, error: errorOf(error, controller.signal) })
    } finally {
      running.delete(request.id)
    }
  }

  async function run(
    request: ComputerRequest,
    signal: AbortSignal,
  ): Promise<ComputerMethods[ComputerMethod]["result"]> {
    const handler = handlerFor(options.handlers, request.method)
    if (handler === undefined) {
      throw new HandlerError(`This computer can't do ${request.method}.`, "unsupported")
    }
    if (options.approve !== undefined) {
      const approved = await options.approve(request)
      if (!approved) {
        throw new HandlerError("Not allowed: you said no on this computer.", "denied")
      }
    }
    return handler(request.params, {
      signal,
      chunk: (data) => connection.send({ type: "chunk", id: request.id, data }),
      unsentBytes: () => connection.unsentBytes(),
    })
  }

  options.cookies?.connect((cookies) => connection.send({ type: "cookies", cookies }))
  connection.start()
  return { close: () => connection.close() }
}

/**
 * A method's handler. The protocol pairs each method with its params, and
 * the server sends them that way; TypeScript can't follow the pairing
 * through a lookup by name, so this is the one place it's told.
 */
function handlerFor(handlers: Handlers, method: ComputerMethod): Handler<ComputerMethod> | undefined {
  return handlers[method] as Handler<ComputerMethod> | undefined
}

/** What to tell the server when a request didn't work. */
function errorOf(error: unknown, signal: AbortSignal): ComputerError {
  if (error instanceof HandlerError) {
    return { message: error.message, code: error.code }
  }
  if (signal.aborted) {
    return { message: "Stopped.", code: "cancelled" }
  }
  const message = error instanceof Error ? error.message : String(error)
  return { message, code: "failed" }
}

/** Who this computer is and what it can do. */
function helloFor(home: string, handlers: Handlers): ComputerHello {
  const capabilities: ComputerCapability[] = []
  if (handlers["shell.run"] !== undefined) {
    capabilities.push("shell")
  }
  if (handlers["files.read"] !== undefined) {
    capabilities.push("files")
  }
  if (handlers["browser.run"] !== undefined) {
    capabilities.push("browser")
  }

  return {
    type: "hello",
    protocol: COMPUTER_PROTOCOL_VERSION,
    os: operatingSystem(),
    arch: process.arch,
    hostname: hostname(),
    home,
    capabilities,
  }
}

function operatingSystem(): ComputerHello["os"] {
  if (process.platform === "darwin" || process.platform === "win32") {
    return process.platform
  }
  return "linux"
}
