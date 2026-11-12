/**
 * A real computer program dialling into the real server: token check, hello,
 * a request all the way through the hub and back, and the browser's cookies
 * going both ways.
 */
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import {
  type ComputerStatus,
  type Handlers,
  type ServedComputer,
  ServerCookies,
  serveComputer,
} from "@app/computer"
import { schema } from "@app/db"
import type { BrowserCookie } from "@app/protocol"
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

  await core.db.insert(schema.user).values({ id: "dana", name: "Dana", email: "dana@example.com" })
  await core.db.insert(schema.user).values({ id: "eve", name: "Eve", email: "eve@example.com" })
})

afterEach(() => {
  computer?.close()
  computer = undefined
})

afterAll(async () => {
  sockets.close()
  await new Promise((resolve) => server.close(resolve))
})

/** A computer that says it has a browser (the browser itself isn't needed here). */
const withBrowser: Handlers = {
  ...echo,
  "browser.open": async () => ({ width: 1280, height: 800, tabs: [], current: 0 }),
}

const SIGNED_IN: BrowserCookie[] = [
  {
    name: "session",
    value: "abc",
    domain: ".github.com",
    path: "/",
    expires: -1,
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
  },
]

/** Starts a computer program, and resolves once it's connected or refused. */
function start(token: string, handlers = echo, cookies?: ServerCookies): Promise<ComputerStatus> {
  return new Promise((resolve) => {
    computer = serveComputer({
      url,
      token,
      home: "/workspace",
      handlers,
      cookies,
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
    const cloud = await core.computers.cloud("dana")
    const token = await core.computers.issueCloudToken("dana")

    expect(await start(token)).toBe("connected")
    expect(core.hub.isOnline("dana", cloud.id)).toBe(true)
    expect((await core.computers.get("dana", cloud.id)).lastSeenAt).not.toBeNull()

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
    const cloud = await core.computers.cloud("dana")
    await start(await core.computers.issueCloudToken("dana"))

    await expect(core.hub.request("eve", cloud.id, "shell.run", { command: "ls" })).rejects.toMatchObject({
      code: "offline",
    })
  })

  it("is refused with a wrong token, and stops trying", async () => {
    expect(await start("not-a-real-token")).toBe("rejected")
  })

  it("goes offline when it disconnects", async () => {
    const cloud = await core.computers.cloud("dana")
    await start(await core.computers.issueCloudToken("dana"))
    computer?.close()

    await expect.poll(() => core.hub.isOnline("dana", cloud.id)).toBe(false)
  })

  it("gets the user's browser cookies in welcome, and the server keeps the ones it sends", async () => {
    await core.browserCookies.save("dana", SIGNED_IN)
    const cookies = new ServerCookies()
    await start(await core.computers.issueCloudToken("dana"), withBrowser, cookies)
    expect(await cookies.load()).toEqual(SIGNED_IN)

    cookies.save([])
    await expect.poll(() => core.browserCookies.load("dana")).toEqual([])
  })

  it("keeps cookies from a computer that didn't say it has a browser out", async () => {
    await core.browserCookies.save("dana", SIGNED_IN)
    const cookies = new ServerCookies()
    await start(await core.computers.issueCloudToken("dana"), echo, cookies)
    // Its welcome had no cookies.
    expect(await cookies.load()).toEqual([])

    cookies.save([])
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await core.browserCookies.load("dana")).toEqual(SIGNED_IN)
  })
})
