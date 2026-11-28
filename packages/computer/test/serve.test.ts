/**
 * The computer program against a fake server: it dials in with its token,
 * says hello, answers requests (streaming, cancel, refusals) and reconnects.
 */
import type { AddressInfo } from "node:net"
import {
  COMPUTER_CLOSE_UNAUTHORIZED,
  COMPUTER_PROTOCOL_VERSION,
  type ComputerHello,
  type ComputerToServer,
  type ServerToComputer,
} from "@app/protocol"
import { afterEach, describe, expect, it } from "vitest"
import { type WebSocket as ServerSocket, WebSocketServer } from "ws"
import { HandlerError, type Handlers, retryDelay, type ServedComputer, serveComputer } from "../src/index.ts"

const FAST_RETRY = { firstMs: 10, maxMs: 40 }

/** One computer connected to the fake server. */
class Line {
  readonly authorization: string | undefined
  private socket: ServerSocket
  private received: ComputerToServer[] = []
  private waiting: (() => void) | null = null

  constructor(socket: ServerSocket, authorization: string | undefined) {
    this.socket = socket
    this.authorization = authorization
    socket.on("message", (data) => {
      this.received.push(JSON.parse(String(data)))
      this.waiting?.()
    })
  }

  send(message: ServerToComputer): void {
    this.socket.send(JSON.stringify(message))
  }

  close(code?: number): void {
    this.socket.close(code)
  }

  /** The next message the computer sends. */
  async next(): Promise<ComputerToServer> {
    while (this.received.length === 0) {
      await new Promise<void>((resolve) => {
        this.waiting = resolve
      })
    }
    return this.received.shift() as ComputerToServer
  }

  /** Waits for hello and welcomes it. */
  async welcome(): Promise<ComputerHello> {
    const hello = (await this.next()) as ComputerHello
    this.send({ type: "welcome", computerId: "c1", name: "Cloud computer" })
    return hello
  }
}

class FakeServer {
  readonly url: string
  private server: WebSocketServer
  private lines: Line[] = []
  private waiting: (() => void) | null = null

  private constructor(server: WebSocketServer) {
    this.server = server
    this.url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`
    server.on("connection", (socket, request) => {
      this.lines.push(new Line(socket, request.headers.authorization))
      this.waiting?.()
    })
  }

  static async start(): Promise<FakeServer> {
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" })
    await new Promise((resolve) => server.once("listening", resolve))
    return new FakeServer(server)
  }

  /** The next computer that connects. */
  async accept(): Promise<Line> {
    while (this.lines.length === 0) {
      await new Promise<void>((resolve) => {
        this.waiting = resolve
      })
    }
    return this.lines.shift() as Line
  }

  stop(): Promise<void> {
    for (const client of this.server.clients) {
      client.terminate()
    }
    return new Promise((resolve) => this.server.close(() => resolve()))
  }
}

/** Handlers for the tests: `shell.run` echoes the command, in two chunks. */
const echo: Handlers = {
  "shell.run": async ({ command }, call) => {
    call.chunk("running ")
    call.chunk(command)
    return { exitCode: 0, killed: false }
  },
}

let server: FakeServer
let computer: ServedComputer | undefined

async function connect(handlers: Handlers, extra: Partial<Parameters<typeof serveComputer>[0]> = {}) {
  server = await FakeServer.start()
  computer = serveComputer({
    url: server.url,
    token: "secret-token",
    home: "/workspace",
    handlers,
    retry: FAST_RETRY,
    ...extra,
  })
  return server.accept()
}

afterEach(async () => {
  computer?.close()
  computer = undefined
  await server?.stop()
})

describe("the computer program", () => {
  it("dials in with its token and says what it can do", async () => {
    const line = await connect(echo)
    const hello = await line.welcome()

    expect(line.authorization).toBe("Bearer secret-token")
    expect(hello).toMatchObject({
      type: "hello",
      protocol: COMPUTER_PROTOCOL_VERSION,
      home: "/workspace",
      capabilities: ["shell"],
    })
  })

  it("streams a request's output, then replies once", async () => {
    const line = await connect(echo)
    await line.welcome()
    line.send({ type: "request", id: 7, method: "shell.run", params: { command: "ls" } })

    expect(await line.next()).toEqual({ type: "chunk", id: 7, data: "running " })
    expect(await line.next()).toEqual({ type: "chunk", id: 7, data: "ls" })
    expect(await line.next()).toEqual({ type: "reply", id: 7, result: { exitCode: 0, killed: false } })
  })

  it("answers a method it has no handler for as unsupported", async () => {
    const line = await connect(echo)
    await line.welcome()
    line.send({ type: "request", id: 1, method: "files.read", params: { path: "a.txt" } })

    expect(await line.next()).toEqual({
      type: "reply",
      id: 1,
      error: { message: "This computer can't do files.read.", code: "unsupported" },
    })
  })

  it("passes a handler's own error on as it is", async () => {
    const line = await connect({
      "files.read": async ({ path }) => {
        throw new HandlerError(`No such file: ${path}`, "not_found")
      },
    })
    await line.welcome()
    line.send({ type: "request", id: 2, method: "files.read", params: { path: "a.txt" } })

    expect(await line.next()).toMatchObject({
      id: 2,
      error: { message: "No such file: a.txt", code: "not_found" },
    })
  })

  it("stops a request when the server cancels it", async () => {
    const line = await connect({
      "shell.run": (_params, call) =>
        new Promise((_resolve, reject) => {
          call.signal.addEventListener("abort", () => reject(new Error("killed")))
        }),
    })
    await line.welcome()
    line.send({ type: "request", id: 3, method: "shell.run", params: { command: "sleep 100" } })
    line.send({ type: "cancel", id: 3 })

    expect(await line.next()).toEqual({
      type: "reply",
      id: 3,
      error: { message: "Stopped.", code: "cancelled" },
    })
  })

  it("asks before each request when told to, and refuses when the answer is no", async () => {
    const asked: string[] = []
    const line = await connect(echo, {
      approve: async (request) => {
        asked.push(request.method)
        return false
      },
    })
    await line.welcome()
    line.send({ type: "request", id: 4, method: "shell.run", params: { command: "rm -rf build" } })

    expect(await line.next()).toMatchObject({ id: 4, error: { code: "denied" } })
    expect(asked).toEqual(["shell.run"])
  })

  it("reconnects and says hello again when the line drops, stopping what was running", async () => {
    let stopped = false
    const line = await connect({
      "shell.run": (_params, call) =>
        new Promise(() => {
          call.signal.addEventListener("abort", () => {
            stopped = true
          })
        }),
    })
    await line.welcome()
    line.send({ type: "request", id: 5, method: "shell.run", params: { command: "sleep 100" } })
    // Let the request start before the line goes.
    await new Promise((resolve) => setTimeout(resolve, 20))
    line.close()

    const again = await server.accept()
    const hello = await again.welcome()
    expect(hello.type).toBe("hello")
    expect(stopped).toBe(true)
  })

  it("stops trying when the server refuses its token", async () => {
    const statuses: string[] = []
    const line = await connect(echo, { onStatus: (status) => statuses.push(status) })
    await line.next()
    line.close(COMPUTER_CLOSE_UNAUTHORIZED)

    // Long enough for several retries, had it kept trying.
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(statuses).toEqual(["disconnected", "rejected"])
  })
})

describe("waiting between tries", () => {
  it("doubles up to the longest wait, somewhere in the upper half", () => {
    const retry = { firstMs: 1000, maxMs: 30_000 }
    for (let failures = 0; failures < 10; failures++) {
      const ceiling = Math.min(30_000, 1000 * 2 ** failures)
      const wait = retryDelay(failures, retry)
      expect(wait).toBeGreaterThanOrEqual(ceiling / 2)
      expect(wait).toBeLessThanOrEqual(ceiling)
    }
  })
})
