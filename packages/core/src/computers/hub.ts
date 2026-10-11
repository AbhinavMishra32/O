/**
 * The hub: every computer connected right now, and the requests sent to them.
 *
 *   hub.attach(identity, hello, link)        a computer passed its token and said hello
 *   await hub.request("alice", cloudId, "shell.run", { command: "ls" }, { signal, onChunk })
 *   hub.isOnline("alice", cloudId)
 *   await hub.waitUntilOnline("alice", cloudId, 60_000)   a machine was just started (5.4)
 *   hub.idle(15 * 60_000)                                  connected, but nothing asked of them lately (5.4)
 *
 * A request, start to finish:
 *
 *   request { id: 12, method, params }   → sent to the computer
 *   chunk { id: 12, data }               → onChunk(data), as many as come
 *   reply { id: 12, result }             → the promise resolves with result
 *   reply { id: 12, error }              → it rejects with a ComputerRequestError
 *   signal aborts (Stop)                 → cancel { id: 12 } is sent, and it rejects "cancelled" at once
 *   no reply in timeoutMs                → the same, as "timeout"
 *   the computer goes offline            → every request still waiting rejects "offline"
 *
 * Only a computer's own user can send it anything: asking for someone else's
 * computer is the same as asking for one that's offline.
 *
 * The hub doesn't know about WebSockets. The server hands it a `link` (send,
 * close) for each connection and passes on what arrives, so the hub can be
 * tested with plain objects.
 *
 * Uses:    @app/protocol (the computer protocol), computers/service.ts (ComputerIdentity)
 * Used by: apps/server (computer-socket.ts), computers/service.ts, later the tools (5.5)
 * Built:   5.3 · waitUntilOnline, idle 5.4
 */
import type {
  ComputerError,
  ComputerHello,
  ComputerMethod,
  ComputerMethods,
  ComputerReply,
  ComputerToServer,
  ServerToComputer,
} from "@app/protocol"
import type { ComputerIdentity } from "./service.ts"

/** The server's end of one computer's connection. */
export interface ComputerLink {
  send(message: ServerToComputer): void
  close(code: number, reason: string): void
}

/** Close code for a connection a newer one from the same computer replaced. */
export const CLOSE_REPLACED = 4000

/** A computer that's connected now. */
export interface OnlineComputer {
  computerId: string
  userId: string
  hello: ComputerHello
  connectedAt: Date
}

/** What the server calls for an attached computer, as things happen on its connection. */
export interface AttachedComputer {
  /** A message arrived from the computer. */
  receive(message: ComputerToServer): void
  /** The connection closed. */
  detach(): void
}

export interface RequestOptions {
  /** Aborting it cancels the request on the computer (Stop). */
  signal?: AbortSignal
  /** Output so far, as it comes. */
  onChunk?(data: string): void
  /** Give up (and cancel it) if there's no reply by then. */
  timeoutMs?: number
}

/** Why a request didn't work: the computer's own error, or the hub's. */
export class ComputerRequestError extends Error {
  readonly code: NonNullable<ComputerError["code"]> | "offline" | "timeout"

  constructor(message: string, code: ComputerRequestError["code"]) {
    super(message)
    this.code = code
  }
}

/** One connection, and the requests waiting on it. */
interface Connection {
  computer: OnlineComputer
  link: ComputerLink
  pending: Map<number, PendingRequest>
  /** When it connected, or a request to it last started or ended (ms). */
  lastActiveAt: number
}

/** Someone waiting for a computer to connect. */
interface OnlineWaiter {
  userId: string
  done(): void
}

interface PendingRequest {
  resolve(result: unknown): void
  reject(error: ComputerRequestError): void
  onChunk?(data: string): void
}

export class ComputerHub {
  /** By computer id. A computer has at most one connection. */
  private connections = new Map<string, Connection>()
  /** Ids only go up, across every computer, so a late reply can't be mistaken for a newer request. */
  private lastRequestId = 0
  /** By computer id: who's waiting for it to connect. */
  private waiters = new Map<string, Set<OnlineWaiter>>()

  /**
   * A computer is in: it passed its token and said hello. If it was already
   * connected (the old line is half dead and it reconnected), the old
   * connection is closed and its requests fail.
   */
  attach(identity: ComputerIdentity, hello: ComputerHello, link: ComputerLink): AttachedComputer {
    const previous = this.connections.get(identity.computerId)
    if (previous !== undefined) {
      this.drop(previous)
      previous.link.close(CLOSE_REPLACED, "Replaced by a newer connection.")
    }

    const connection: Connection = {
      computer: { ...identity, hello, connectedAt: new Date() },
      link,
      pending: new Map(),
      lastActiveAt: Date.now(),
    }
    this.connections.set(identity.computerId, connection)
    this.wakeWaiters(identity)

    return {
      receive: (message) => this.receive(connection, message),
      detach: () => this.drop(connection),
    }
  }

  isOnline(userId: string, computerId: string): boolean {
    return this.connectionOf(userId, computerId) !== undefined
  }

  /**
   * Computers that are connected but have had nothing to do for `idleMs`:
   * nothing running now, and no request started or ended since then.
   */
  idle(idleMs: number, now = Date.now()): OnlineComputer[] {
    const computers: OnlineComputer[] = []
    for (const connection of this.connections.values()) {
      const quietFor = now - connection.lastActiveAt
      if (connection.pending.size === 0 && quietFor >= idleMs) {
        computers.push(connection.computer)
      }
    }
    return computers
  }

  /**
   * Resolves once the computer is connected (at once if it already is).
   * Rejects "offline" if it hasn't connected in time.
   */
  waitUntilOnline(userId: string, computerId: string, timeoutMs: number): Promise<void> {
    if (this.isOnline(userId, computerId)) {
      return Promise.resolve()
    }

    return new Promise((resolve, reject) => {
      const waiting = this.waiters.get(computerId) ?? new Set<OnlineWaiter>()
      this.waiters.set(computerId, waiting)

      const timer = setTimeout(() => {
        waiting.delete(waiter)
        if (waiting.size === 0) {
          this.waiters.delete(computerId)
        }
        const seconds = Math.round(timeoutMs / 1000)
        reject(new ComputerRequestError(`The computer didn't connect within ${seconds} s.`, "offline"))
      }, timeoutMs)

      const waiter: OnlineWaiter = {
        userId,
        done: () => {
          clearTimeout(timer)
          resolve()
        },
      }
      waiting.add(waiter)
    })
  }

  /** The user's computers that are connected now. */
  online(userId: string): OnlineComputer[] {
    const computers: OnlineComputer[] = []
    for (const connection of this.connections.values()) {
      if (connection.computer.userId === userId) {
        computers.push(connection.computer)
      }
    }
    return computers
  }

  /** Sends a request to one of the user's computers and waits for its reply. */
  request<M extends ComputerMethod>(
    userId: string,
    computerId: string,
    method: M,
    params: ComputerMethods[M]["params"],
    options: RequestOptions = {},
  ): Promise<ComputerMethods[M]["result"]> {
    const connection = this.connectionOf(userId, computerId)
    if (connection === undefined) {
      return Promise.reject(new ComputerRequestError("That computer isn't connected.", "offline"))
    }
    if (options.signal?.aborted) {
      return Promise.reject(new ComputerRequestError("Stopped.", "cancelled"))
    }

    this.lastRequestId++
    const id = this.lastRequestId

    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined

      // Every way this request ends goes through here, once.
      const finish = () => {
        connection.pending.delete(id)
        connection.lastActiveAt = Date.now()
        options.signal?.removeEventListener("abort", onAbort)
        if (timer !== undefined) {
          clearTimeout(timer)
        }
      }
      // Stop or timeout: tell the computer to stop, and don't wait for it.
      const giveUp = (error: ComputerRequestError) => {
        finish()
        connection.link.send({ type: "cancel", id })
        reject(error)
      }
      const onAbort = () => giveUp(new ComputerRequestError("Stopped.", "cancelled"))

      connection.pending.set(id, {
        resolve: (result) => {
          finish()
          resolve(result as ComputerMethods[M]["result"])
        },
        reject: (error) => {
          finish()
          reject(error)
        },
        onChunk: options.onChunk,
      })
      options.signal?.addEventListener("abort", onAbort)
      if (options.timeoutMs !== undefined) {
        const seconds = Math.round(options.timeoutMs / 1000)
        timer = setTimeout(
          () => giveUp(new ComputerRequestError(`No answer in ${seconds} s.`, "timeout")),
          options.timeoutMs,
        )
      }

      connection.lastActiveAt = Date.now()
      connection.link.send({ type: "request", id, method, params })
    })
  }

  private receive(connection: Connection, message: ComputerToServer): void {
    // Only a connection that's still the current one counts.
    if (this.connections.get(connection.computer.computerId) !== connection) {
      return
    }
    if (message.type === "chunk") {
      connection.pending.get(message.id)?.onChunk?.(message.data)
    } else if (message.type === "reply") {
      this.settle(connection, message)
    }
    // A second hello on the same connection means nothing.
  }

  private settle(connection: Connection, reply: ComputerReply): void {
    // Unknown ids are replies to requests already given up on (Stop, timeout).
    const pending = connection.pending.get(reply.id)
    if (pending === undefined) {
      return
    }
    if ("error" in reply) {
      pending.reject(new ComputerRequestError(reply.error.message, reply.error.code ?? "failed"))
    } else {
      pending.resolve(reply.result)
    }
  }

  /** The connection is gone: forget it, and fail what was waiting on it. */
  private drop(connection: Connection): void {
    if (this.connections.get(connection.computer.computerId) === connection) {
      this.connections.delete(connection.computer.computerId)
    }
    const waiting = [...connection.pending.values()]
    for (const pending of waiting) {
      pending.reject(new ComputerRequestError("The computer disconnected.", "offline"))
    }
  }

  /** A computer just connected: tell whoever (of its own user) was waiting for it. */
  private wakeWaiters(identity: ComputerIdentity): void {
    const waiting = this.waiters.get(identity.computerId)
    if (waiting === undefined) {
      return
    }
    for (const waiter of [...waiting]) {
      if (waiter.userId === identity.userId) {
        waiting.delete(waiter)
        waiter.done()
      }
    }
    if (waiting.size === 0) {
      this.waiters.delete(identity.computerId)
    }
  }

  private connectionOf(userId: string, computerId: string): Connection | undefined {
    const connection = this.connections.get(computerId)
    if (connection === undefined || connection.computer.userId !== userId) {
      return undefined
    }
    return connection
  }
}
