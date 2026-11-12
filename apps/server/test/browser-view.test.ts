/**
 * GET /api/computers/cloud/browser/:agentId/view: an agent's browser, live.
 * A real computer program dials into the real server; its browser.view sends
 * frames, and they arrive as Server-Sent Events. Closing the stream cancels
 * it on the computer.
 */
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { type Handlers, type ServedComputer, serveComputer } from "@app/computer"
import type { BrowserFrame } from "@app/protocol"
import { createAdaptorServer } from "@hono/node-server"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { type ApiCaller, app, core, signUp } from "./helpers.ts"

const { acceptComputers, COMPUTER_PATH } = await import("../src/computer-socket.ts")

const FRAME: BrowserFrame = { jpeg: "/9j/4AAQ", url: "https://example.com/", width: 1280, height: 800 }

let server: Server
let url: string
let sockets: ReturnType<typeof acceptComputers>
let computer: ServedComputer | undefined
/** Set when the computer's browser.view was cancelled. */
let viewCancelled = false

/** A computer whose browser sends one frame, then waits until it's cancelled. */
const browser: Handlers = {
  "browser.open": async () => ({ width: 1280, height: 800, tabs: [], current: 0 }),
  "browser.view": async (_params, call) => {
    call.chunk(JSON.stringify(FRAME))
    await new Promise((resolve) => call.signal.addEventListener("abort", resolve))
    viewCancelled = true
    throw new Error("cancelled")
  },
}

beforeAll(async () => {
  server = createAdaptorServer({ fetch: app.fetch }) as Server
  sockets = acceptComputers(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}${COMPUTER_PATH}`
})

afterEach(() => {
  computer?.close()
  computer = undefined
  viewCancelled = false
})

afterAll(async () => {
  sockets.close()
  await new Promise((resolve) => server.close(resolve))
})

/** A user with an agent. */
async function userWithAgent(email: string) {
  const caller = await signUp(email)
  const session = await (await caller("GET", "/api/auth/get-session")).json()
  const agent = await (await caller("POST", "/api/agents", { name: "Researcher" })).json()
  return { caller, userId: session.user.id as string, agentId: agent.id as string }
}

/** Connects the user's cloud computer, the way a booted machine would. */
async function connectCloud(userId: string): Promise<void> {
  const token = await core.computers.issueCloudToken(userId)
  await new Promise<void>((resolve) => {
    computer = serveComputer({
      url,
      token,
      home: "/workspace",
      handlers: browser,
      retry: { firstMs: 10, maxMs: 40 },
      onStatus: (status) => {
        if (status === "connected") {
          resolve()
        }
      },
    })
  })
}

/** The first `data:` of a stream, parsed. */
async function firstData(response: Response): Promise<unknown> {
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader()
  if (reader === undefined) {
    throw new Error("The response has no body")
  }
  let buffer = ""
  while (true) {
    const { value, done } = await reader.read()
    if (done) {
      throw new Error("The stream ended before any data")
    }
    buffer += value
    for (const line of buffer.split("\n")) {
      if (line.startsWith("data: ")) {
        await reader.cancel()
        return JSON.parse(line.slice("data: ".length))
      }
    }
  }
}

describe("watching an agent's browser", () => {
  it("streams the computer's frames, and stops the screencast when you close it", async () => {
    const { caller, userId, agentId } = await userWithAgent("watcher@example.com")
    await connectCloud(userId)

    const response = await caller("GET", `/api/computers/cloud/browser/${agentId}/view`)
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("text/event-stream")

    expect(await firstData(response)).toEqual(FRAME)
    await expect.poll(() => viewCancelled).toBe(true)
  })

  it("says the computer is off instead of starting it", async () => {
    const { caller, agentId } = await userWithAgent("off@example.com")

    const response = await caller("GET", `/api/computers/cloud/browser/${agentId}/view`)
    expect(response.status).toBe(409)
  })

  it("won't show someone else's agent", async () => {
    const owner = await userWithAgent("owner@example.com")
    const other: ApiCaller = await signUp("other@example.com")

    const response = await other("GET", `/api/computers/cloud/browser/${owner.agentId}/view`)
    expect(response.status).toBe(404)
  })
})
