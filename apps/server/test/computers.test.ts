/**
 * A real computer program dialling into the real server: token check, hello,
 * and a request all the way through the hub and back.
 */
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { type ComputerStatus, type Handlers, type ServedComputer, serveComputer } from "@app/computer"
import { schema } from "@app/db"
import { createAdaptorServer } from "@hono/node-server"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { app, core } from "./helpers.ts"

const { acceptComputers, COMPUTER_PATH } = await import("../src/computer-socket.ts")

const FAST_RETRY = { firstMs: 10, maxMs: 40 }

const echo: Handlers = {
  "shell.run": async ({ command }, call) => {
    call.chunk(`$ ${command}\n`)
    return { exitCode: 0, killed: false }
  },
}

let server: Server
let url: string
let sockets: ReturnType<typeof acceptComputers>
let computer: ServedComputer | undefined

beforeAll(async () => {
  server = createAdaptorServer({ fetch: app.fetch }) as Server
  sockets = acceptComputers(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}${COMPUTER_PATH}`

  core.db.insert(schema.user).values({ id: "dana", name: "Dana", email: "dana@example.com" }).run()
  core.db.insert(schema.user).values({ id: "eve", name: "Eve", email: "eve@example.com" }).run()
})

afterEach(() => {
  computer?.close()
  computer = undefined
})

afterAll(async () => {
  sockets.close()
  await new Promise((resolve) => server.close(resolve))
})

/** Starts a computer program, and resolves once it's connected or refused. */
function start(token: string): Promise<ComputerStatus> {
  return new Promise((resolve) => {
    computer = serveComputer({
      url,
      token,
      home: "/workspace",
      handlers: echo,
      retry: FAST_RETRY,
      onStatus: (status) => {
        if (status !== "disconnected") {
          resolve(status)
        }
      },
    })
  })
}

describe("computers dialling in", () => {
  it("connects with its token, and runs a request sent through the hub", async () => {
    const cloud = core.computers.cloud("dana")
    const token = core.computers.issueCloudToken("dana")

    expect(await start(token)).toBe("connected")
    expect(core.hub.isOnline("dana", cloud.id)).toBe(true)
    expect(core.computers.get("dana", cloud.id).lastSeenAt).not.toBeNull()

    const chunks: string[] = []
    const result = await core.hub.request(
      "dana",
      cloud.id,
      "shell.run",
      { command: "ls" },
      {
        onChunk: (data) => chunks.push(data),
      },
    )
    expect(result).toEqual({ exitCode: 0, killed: false })
    expect(chunks).toEqual(["$ ls\n"])
  })

  it("is only reachable by its own user", async () => {
    const cloud = core.computers.cloud("dana")
    await start(core.computers.issueCloudToken("dana"))

    await expect(core.hub.request("eve", cloud.id, "shell.run", { command: "ls" })).rejects.toMatchObject({
      code: "offline",
    })
  })

  it("is refused with a wrong token, and stops trying", async () => {
    expect(await start("not-a-real-token")).toBe("rejected")
  })

  it("goes offline when it disconnects", async () => {
    const cloud = core.computers.cloud("dana")
    await start(core.computers.issueCloudToken("dana"))
    computer?.close()

    await expect.poll(() => core.hub.isOnline("dana", cloud.id)).toBe(false)
  })
})
