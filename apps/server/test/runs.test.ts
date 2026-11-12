/**
 * Sending messages and stopping runs through the API.
 *
 * These test accounts have no model connected, so the runs fail quickly
 * ("no model yet") instead of calling a real provider. The runner itself is
 * tested against a fake model in packages/core/test/runner.test.ts.
 */
import { describe, expect, it } from "vitest"
import { core, signUp } from "./helpers.ts"

async function userWithChat(email: string) {
  const caller = await signUp(email)
  const agent = await (await caller("POST", "/api/agents", { name: "Researcher" })).json()
  const chat = await (await caller("POST", `/api/agents/${agent.id}/chats`)).json()
  return { caller, chatId: chat.id as string }
}

describe("sending a message", () => {
  it("answers 202 with the run, and the message is in the chat", async () => {
    const alice = await userWithChat("alice-send@example.com")

    const response = await alice.caller("POST", `/api/chats/${alice.chatId}/messages`, {
      text: "hi",
      clientMessageId: "client-1",
    })

    expect(response.status).toBe(202)
    const { run } = await response.json()
    expect(run).toMatchObject({ chatId: alice.chatId })
    expect(run).not.toHaveProperty("userId")

    const messages = await (await alice.caller("GET", `/api/chats/${alice.chatId}/messages`)).json()
    expect(messages.messages).toMatchObject([{ role: "user", content: "hi" }])
  })

  it("refuses an empty message", async () => {
    const alice = await userWithChat("alice-empty@example.com")

    const response = await alice.caller("POST", `/api/chats/${alice.chatId}/messages`, {
      text: "  ",
      clientMessageId: "client-1",
    })

    expect(response.status).toBe(400)
  })
})

describe("active runs", () => {
  it("lists only your own", async () => {
    const alice = await userWithChat("alice-active@example.com")
    const bob = await signUp("bob-active@example.com")

    const response = await alice.caller("GET", "/api/runs/active")

    expect(response.status).toBe(200)
    expect(await response.json()).toHaveProperty("runs")
    expect(await (await bob("GET", "/api/runs/active")).json()).toEqual({ runs: [] })
  })
})

describe("stopping a run", () => {
  it("answers with what was taken back, and only the owner can stop it", async () => {
    const alice = await userWithChat("alice-stop@example.com")
    const bob = await signUp("bob-stop@example.com")
    const { run } = await (
      await alice.caller("POST", `/api/chats/${alice.chatId}/messages`, {
        text: "hi",
        clientMessageId: "client-1",
      })
    ).json()

    expect((await bob("POST", `/api/runs/${run.id}/cancel`)).status).toBe(404)
    expect(
      (await bob("POST", `/api/chats/${alice.chatId}/messages`, { text: "x", clientMessageId: "c" })).status,
    ).toBe(404)
    const stopped = await alice.caller("POST", `/api/runs/${run.id}/cancel`)
    expect(stopped.status).toBe(200)
    expect(await stopped.json()).toEqual({ takenBack: [] })
  })
})

describe("messages waiting for the agent", () => {
  it("lists, changes and takes back your own", async () => {
    const alice = await userWithChat("alice-queue@example.com")
    const bob = await signUp("bob-queue@example.com")
    const { user } = await (await alice.caller("GET", "/api/auth/get-session")).json()
    const waiting = await core.queue.add(user.id, alice.chatId, "later", "client-1", "follow_up")
    const queue = `/api/chats/${alice.chatId}/queue`

    expect(await (await alice.caller("GET", queue)).json()).toMatchObject({ queued: [{ text: "later" }] })
    expect((await bob("GET", queue)).status).toBe(404)
    expect((await bob("DELETE", `${queue}/${waiting.id}`)).status).toBe(404)

    const changed = await alice.caller("PATCH", `${queue}/${waiting.id}`, { text: "now", delivery: "steer" })
    expect(await changed.json()).toMatchObject({ text: "now", delivery: "steer" })

    expect((await alice.caller("DELETE", `${queue}/${waiting.id}`)).status).toBe(204)
    expect((await alice.caller("DELETE", `${queue}/${waiting.id}`)).status).toBe(404)
  })
})
