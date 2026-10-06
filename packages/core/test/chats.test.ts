import { describe, expect, it } from "vitest"
import { MAX_TITLE_LENGTH } from "../src/chat/chat-service.ts"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = createTestCore()
  const agent = await core.agents.create("alice", { name: "Researcher" })
  return { core, agentId: agent.id }
}

describe("chats", () => {
  it("starts a new chat with an agent", async () => {
    const { core, agentId } = await setup()

    const chat = core.chats.create("alice", agentId)

    expect(chat).toMatchObject({ agentId, title: "New chat" })
    expect(core.chats.get("alice", chat.id)).toEqual(chat)
  })

  it("lists an agent's chats, most recently used first", async () => {
    const { core, agentId } = await setup()
    const first = core.chats.create("alice", agentId)
    const second = core.chats.create("alice", agentId)

    expect(core.chats.list("alice", agentId).map((chat) => chat.id)).toEqual([second.id, first.id])

    // Renaming counts as using it. (A moment later, so the times differ.)
    await new Promise((resolve) => setTimeout(resolve, 5))
    core.chats.rename("alice", first.id, "Papers on memory")
    expect(core.chats.list("alice", agentId).map((chat) => chat.id)).toEqual([first.id, second.id])
  })

  it("keeps each agent's chats separate", async () => {
    const { core, agentId } = await setup()
    const writer = await core.agents.create("alice", { name: "Writer" })
    core.chats.create("alice", agentId)

    expect(core.chats.list("alice", writer.id)).toEqual([])
  })

  it("renames a chat, trimming the title", async () => {
    const { core, agentId } = await setup()
    const chat = core.chats.create("alice", agentId)

    const renamed = core.chats.rename("alice", chat.id, "  Papers on memory  ")

    expect(renamed.title).toBe("Papers on memory")
  })

  it("checks titles", async () => {
    const { core, agentId } = await setup()
    const chat = core.chats.create("alice", agentId)

    expect(() => core.chats.rename("alice", chat.id, "   ")).toThrow("Give the chat a title")
    expect(() => core.chats.rename("alice", chat.id, "x".repeat(MAX_TITLE_LENGTH + 1))).toThrow(
      `at most ${MAX_TITLE_LENGTH} characters`,
    )
  })

  it("deletes a chat", async () => {
    const { core, agentId } = await setup()
    const chat = core.chats.create("alice", agentId)

    core.chats.remove("alice", chat.id)

    expect(() => core.chats.get("alice", chat.id)).toThrow("Chat not found")
    expect(core.chats.list("alice", agentId)).toEqual([])
  })

  it("deletes an agent's chats with the agent", async () => {
    const { core, agentId } = await setup()
    const chat = core.chats.create("alice", agentId)

    core.agents.remove("alice", agentId)

    expect(() => core.chats.get("alice", chat.id)).toThrow("Chat not found")
  })

  it("does not let one user see or touch another user's chats", async () => {
    const { core, agentId } = await setup()
    const chat = core.chats.create("alice", agentId)

    expect(() => core.chats.create("bob", agentId)).toThrow("Agent not found")
    expect(() => core.chats.list("bob", agentId)).toThrow("Agent not found")
    expect(() => core.chats.get("bob", chat.id)).toThrow("Chat not found")
    expect(() => core.chats.rename("bob", chat.id, "Mine now")).toThrow("Chat not found")
    expect(() => core.chats.remove("bob", chat.id)).toThrow("Chat not found")

    expect(core.chats.get("alice", chat.id).title).toBe("New chat")
  })
})
