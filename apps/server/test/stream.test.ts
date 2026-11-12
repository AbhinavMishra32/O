/**
 * GET /api/stream: one Server-Sent Events stream per device.
 *
 * Nothing sends messages through the API yet (the runner arrives in 3.5), so
 * these tests queue messages with core.runs directly and watch them arrive.
 */
import { describe, expect, it } from "vitest"
import { type ApiCaller, app, core, signUp } from "./helpers.ts"

interface SSEMessage {
  id: string | null
  data: { type: string; id?: number; chatId: string }
}

/** Reads SSE messages from a streaming response until it has `count`, then closes it. */
async function readMessages(response: Response, count: number): Promise<SSEMessage[]> {
  const body = response.body
  if (!body) {
    throw new Error("The response has no body")
  }
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const messages: SSEMessage[] = []
  let buffer = ""

  while (messages.length < count) {
    const chunk = await reader.read()
    if (chunk.done) {
      break
    }
    buffer += decoder.decode(chunk.value, { stream: true })

    // A message ends with a blank line.
    let end = buffer.indexOf("\n\n")
    while (end !== -1) {
      const block = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      const message = parseBlock(block)
      if (message) {
        messages.push(message)
      }
      end = buffer.indexOf("\n\n")
    }
  }

  await reader.cancel()
  return messages
}

/** "id: 4\ndata: {...}" → { id: "4", data: {...} }. Keep-alive comments → null. */
function parseBlock(block: string): SSEMessage | null {
  let id: string | null = null
  let data: string | null = null
  for (const line of block.split("\n")) {
    if (line.startsWith("id: ")) {
      id = line.slice("id: ".length)
    }
    if (line.startsWith("data: ")) {
      data = line.slice("data: ".length)
    }
  }
  if (data === null) {
    return null
  }
  return { id, data: JSON.parse(data) }
}

/** A user with an agent and a chat, and their user id (for core.runs). */
async function userWithChat(email: string) {
  const caller = await signUp(email)
  const session = await (await caller("GET", "/api/auth/get-session")).json()
  const agent = await (await caller("POST", "/api/agents", { name: "Researcher" })).json()
  const chat = await (await caller("POST", `/api/agents/${agent.id}/chats`)).json()
  return { caller, userId: session.user.id as string, chatId: chat.id as string }
}

function typesOf(messages: SSEMessage[]): string[] {
  const types: string[] = []
  for (const message of messages) {
    types.push(message.data.type)
  }
  return types
}

describe("the live stream", () => {
  it("needs a signed-in user", async () => {
    const response = await app.request("/api/stream")

    expect(response.status).toBe(401)
  })

  it("streams your events as they happen, each saved one with its id", async () => {
    const alice = await userWithChat("alice-stream@example.com")
    const stream = await alice.caller("GET", "/api/stream")
    expect(stream.status).toBe(200)
    expect(stream.headers.get("content-type")).toContain("text/event-stream")

    const reading = readMessages(stream, 2)
    await core.runs.enqueue(alice.userId, alice.chatId, "hi", "client-1")
    const messages = await reading

    expect(typesOf(messages)).toEqual(["message.completed", "run.queued"])
    for (const message of messages) {
      expect(message.id).toBe(String(message.data.id))
    }
  })

  it("catches a reconnecting device up from Last-Event-ID", async () => {
    const alice = await userWithChat("alice-reconnect@example.com")
    await core.runs.enqueue(alice.userId, alice.chatId, "one", "client-1")
    await core.runs.enqueue(alice.userId, alice.chatId, "two", "client-2")
    const firstEvent = (await core.events.after(alice.userId, 0))[0]
    const lastSeen = String(firstEvent?.id)

    const stream = await alice.caller("GET", "/api/stream", undefined, { "Last-Event-ID": lastSeen })
    const messages = await readMessages(stream, 3)

    expect(typesOf(messages)).toEqual(["run.queued", "message.completed", "run.queued"])
    for (const message of messages) {
      expect(Number(message.id)).toBeGreaterThan(Number(lastSeen))
    }
  })

  it("only ever streams your own events", async () => {
    const alice = await userWithChat("alice-own@example.com")
    const bob: { caller: ApiCaller; userId: string; chatId: string } =
      await userWithChat("bob-own@example.com")

    const bobStream = await bob.caller("GET", "/api/stream")
    const reading = readMessages(bobStream, 2)
    await core.runs.enqueue(alice.userId, alice.chatId, "private", "client-1")
    await core.runs.enqueue(bob.userId, bob.chatId, "hello", "client-1")
    const messages = await reading

    for (const message of messages) {
      expect(message.data.chatId).toBe(bob.chatId)
    }
  })
})
