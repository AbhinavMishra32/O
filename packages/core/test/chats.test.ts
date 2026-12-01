import { describe, expect, it } from "vitest"
import { MAX_TITLE_LENGTH, titleFrom } from "../src/chat/chat-service.ts"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = await createTestCore()
  const agent = await core.agents.create("alice", { name: "Researcher" })
  return { core, agentId: agent.id }
}

describe("chats", () => {
  it("starts a new chat with an agent", async () => {
    const { core, agentId } = await setup()

    const chat = await core.chats.create("alice", agentId)

    expect(chat).toMatchObject({ agentId, title: "New chat" })
    expect(await core.chats.get("alice", chat.id)).toEqual(chat)
  })

  it("lists an agent's chats, most recently used first", async () => {
    const { core, agentId } = await setup()
    const first = await core.chats.create("alice", agentId)
    const second = await core.chats.create("alice", agentId)

    expect((await core.chats.list("alice", agentId)).map((chat) => chat.id)).toEqual([second.id, first.id])

    // Renaming counts as using it. (A moment later, so the times differ.)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await core.chats.rename("alice", first.id, "Papers on memory")
    expect((await core.chats.list("alice", agentId)).map((chat) => chat.id)).toEqual([first.id, second.id])
  })

  it("keeps each agent's chats separate", async () => {
    const { core, agentId } = await setup()
    const writer = await core.agents.create("alice", { name: "Writer" })
    await core.chats.create("alice", agentId)

    expect(await core.chats.list("alice", writer.id)).toEqual([])
  })

  it("renames a chat, trimming the title", async () => {
    const { core, agentId } = await setup()
    const chat = await core.chats.create("alice", agentId)

    const renamed = await core.chats.rename("alice", chat.id, "  Papers on memory  ")

    expect(renamed.title).toBe("Papers on memory")
  })

  it("checks titles", async () => {
    const { core, agentId } = await setup()
    const chat = await core.chats.create("alice", agentId)

    await expect(core.chats.rename("alice", chat.id, "   ")).rejects.toThrow("Give the chat a title")
    await expect(core.chats.rename("alice", chat.id, "x".repeat(MAX_TITLE_LENGTH + 1))).rejects.toThrow(
      `at most ${MAX_TITLE_LENGTH} characters`,
    )
  })

  it("deletes a chat", async () => {
    const { core, agentId } = await setup()
    const chat = await core.chats.create("alice", agentId)

    await core.chats.remove("alice", chat.id)

    await expect(core.chats.get("alice", chat.id)).rejects.toThrow("Chat not found")
    expect(await core.chats.list("alice", agentId)).toEqual([])
  })

  it("deletes an agent's chats with the agent", async () => {
    const { core, agentId } = await setup()
    const chat = await core.chats.create("alice", agentId)

    await core.agents.remove("alice", agentId)

    await expect(core.chats.get("alice", chat.id)).rejects.toThrow("Chat not found")
  })

  it("does not let one user see or touch another user's chats", async () => {
    const { core, agentId } = await setup()
    const chat = await core.chats.create("alice", agentId)

    await expect(core.chats.create("bob", agentId)).rejects.toThrow("Agent not found")
    await expect(core.chats.list("bob", agentId)).rejects.toThrow("Agent not found")
    await expect(core.chats.get("bob", chat.id)).rejects.toThrow("Chat not found")
    await expect(core.chats.rename("bob", chat.id, "Mine now")).rejects.toThrow("Chat not found")
    await expect(core.chats.remove("bob", chat.id)).rejects.toThrow("Chat not found")

    expect((await core.chats.get("alice", chat.id)).title).toBe("New chat")
  })
})

describe("a chat's name from its first message", () => {
  it("is the first line with words in it, cut at a word", () => {
    expect(titleFrom("Buy the blue mug")).toBe("Buy the blue mug")
    expect(titleFrom("\n\n  Plan   a trip \nto Rome")).toBe("Plan a trip")
    expect(titleFrom("Compare the three cheapest flights from Berlin to Lisbon, then book one")).toBe(
      "Compare the three cheapest flights from Berlin to Lisbon…",
    )
    expect(titleFrom(`https://example.com/${"a".repeat(200)}`)).toHaveLength(61)
    expect(titleFrom(" \n ")).toBeNull()
  })
})
