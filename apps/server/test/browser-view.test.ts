/**
 * /api/chats/:chatId/browser: a chat's browser, live, and used by hand.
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

const FRAME: BrowserFrame = {
  type: "frame",
  tab: "t1",
  jpeg: "/9j/4AAQ",
  url: "https://example.com/",
  width: 1280,
  height: 800,
}

let server: Server
let url: string
let sockets: ReturnType<typeof acceptComputers>
let computer: ServedComputer | undefined
/** Set when the computer's browser.view was cancelled. */
let viewCancelled = false
/** What else the computer was asked. */
let asked: { method: string; params: unknown }[] = []

/** A computer whose browser sends one frame, then waits until it's cancelled. */
const browser: Handlers = {
  "browser.run": async () => ({ content: [] }),
  "browser.input": note("browser.input"),
  "browser.go": note("browser.go"),
  "browser.save": note("browser.save"),
  "browser.closeTab": note("browser.closeTab"),
  "browser.closeSession": note("browser.closeSession"),
  "browser.view": async (_params, call) => {
    call.chunk(JSON.stringify(FRAME))
    await new Promise((resolve) => call.signal.addEventListener("abort", resolve))
    viewCancelled = true
    throw new Error("cancelled")
  },
}

function note(method: string) {
  return async (params: unknown) => {
    asked.push({ method, params })
    return {}
  }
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
  asked = []
})

afterAll(async () => {
  sockets.close()
  await new Promise((resolve) => server.close(resolve))
})

/** A user with an agent and a chat. */
async function userWithChat(email: string) {
  const caller = await signUp(email)
  const session = await (await caller("GET", "/api/auth/get-session")).json()
  const agent = await (await caller("POST", "/api/agents", { name: "Researcher" })).json()
  const chat = await (await caller("POST", `/api/agents/${agent.id}/chats`)).json()
  return { caller, userId: session.user.id as string, chatId: chat.id as string }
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

describe("a chat's browser", () => {
  it("streams the computer's frames, and stops the screencast when you close it", async () => {
    const { caller, userId, chatId } = await userWithChat("watcher@example.com")
    await connectCloud(userId)

    const response = await caller("GET", `/api/chats/${chatId}/browser`)
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("text/event-stream")

    expect(await firstData(response)).toEqual(FRAME)
    await expect.poll(() => viewCancelled).toBe(true)
  })

  it("says the computer is off instead of starting it", async () => {
    const { caller, chatId } = await userWithChat("off@example.com")

    const response = await caller("GET", `/api/chats/${chatId}/browser`)
    expect(response.status).toBe(409)
  })

  it("won't show or hand over someone else's chat", async () => {
    const owner = await userWithChat("owner@example.com")
    const other: ApiCaller = await signUp("other@example.com")

    const response = await other("GET", `/api/chats/${owner.chatId}/browser`)
    expect(response.status).toBe(404)
    const go = await other("POST", `/api/chats/${owner.chatId}/browser/go`, { back: true })
    expect(go.status).toBe(404)
  })

  it("passes on what you do when you take it over, and only what a browser takes", async () => {
    const { caller, userId, chatId } = await userWithChat("hands@example.com")
    await connectCloud(userId)
    const events = [
      { type: "down", x: 10, y: 20, t: 1 },
      { type: "text", text: "hello", t: 2 },
    ]

    expect((await caller("POST", `/api/chats/${chatId}/browser/input`, { events })).status).toBe(204)
    expect((await caller("POST", `/api/chats/${chatId}/browser/go`, { url: "https://a.com" })).status).toBe(
      204,
    )
    expect((await caller("POST", `/api/chats/${chatId}/browser/save`)).status).toBe(204)
    expect((await caller("DELETE", `/api/chats/${chatId}/browser/tabs/t1`)).status).toBe(204)
    expect(asked).toEqual([
      { method: "browser.input", params: { session: chatId, events } },
      { method: "browser.go", params: { session: chatId, url: "https://a.com" } },
      { method: "browser.save", params: { session: chatId } },
      { method: "browser.closeTab", params: { session: chatId, tab: "t1" } },
    ])

    const file = await caller("POST", `/api/chats/${chatId}/browser/go`, { url: "file:///etc/passwd" })
    expect(file.status).toBe(400)
  })

  it("closes a deleted chat's browser", async () => {
    const { caller, userId, chatId } = await userWithChat("deleter@example.com")
    await connectCloud(userId)
    expect((await caller("DELETE", `/api/chats/${chatId}`)).status).toBe(204)
    await expect.poll(() => asked).toEqual([{ method: "browser.closeSession", params: { session: chatId } }])
  })
})
