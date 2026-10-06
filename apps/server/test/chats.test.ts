import { describe, expect, it } from "vitest"
import { signUp } from "./helpers.ts"

describe("chats API", () => {
  it("starts, lists, renames and deletes chats", async () => {
    const alice = await signUp("alice-chats@example.com")
    const agent = await (await alice("POST", "/api/agents", { name: "Researcher" })).json()
    const agentChats = `/api/agents/${agent.id}/chats`

    expect((await (await alice("GET", agentChats)).json()).chats).toEqual([])

    const created = await alice("POST", agentChats)
    expect(created.status).toBe(201)
    const chat = await created.json()
    expect(chat).toMatchObject({ agentId: agent.id, title: "New chat" })
    expect(typeof chat.createdAt).toBe("number")

    const list = await (await alice("GET", agentChats)).json()
    expect(list.chats.map((item: { id: string }) => item.id)).toEqual([chat.id])

    const renamed = await alice("PATCH", `/api/chats/${chat.id}`, { title: "Papers on memory" })
    expect(renamed.status).toBe(200)
    expect((await renamed.json()).title).toBe("Papers on memory")

    expect((await alice("PATCH", `/api/chats/${chat.id}`, { title: " " })).status).toBe(400)

    const messages = await alice("GET", `/api/chats/${chat.id}/messages`)
    expect(messages.status).toBe(200)
    expect((await messages.json()).messages).toEqual([])

    expect((await alice("DELETE", `/api/chats/${chat.id}`)).status).toBe(204)
    expect((await (await alice("GET", agentChats)).json()).chats).toEqual([])
  })

  it("keeps each user's chats to themselves", async () => {
    const alice = await signUp("alice-chats-private@example.com")
    const bob = await signUp("bob-chats-private@example.com")
    const agent = await (await alice("POST", "/api/agents", { name: "Researcher" })).json()
    const chat = await (await alice("POST", `/api/agents/${agent.id}/chats`)).json()

    expect((await bob("GET", `/api/agents/${agent.id}/chats`)).status).toBe(404)
    expect((await bob("POST", `/api/agents/${agent.id}/chats`)).status).toBe(404)
    expect((await bob("PATCH", `/api/chats/${chat.id}`, { title: "Mine" })).status).toBe(404)
    expect((await bob("DELETE", `/api/chats/${chat.id}`)).status).toBe(404)
    expect((await bob("GET", `/api/chats/${chat.id}/messages`)).status).toBe(404)

    expect((await alice("GET", `/api/agents/${agent.id}/chats`)).status).toBe(200)
  })
})
