/**
 * The Memory page's view of memory: whose each document is, and who made
 * each change, in which chat.
 */
import { CoreDocsPart } from "@app/memory"
import { describe, expect, it } from "vitest"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = await createTestCore()
  const agent = await core.agents.create("alice", { name: "Assistant" })
  const chat = await core.chats.create("alice", agent.id)
  const run = await core.runs.enqueue("alice", chat.id, "I prefer short answers", "client-1")
  const coreDocs = new CoreDocsPart(core.db)
  return { core, coreDocs, agentId: agent.id, chatId: chat.id, runId: run.id }
}

describe("the Memory page's memory", () => {
  it("names the agent that made a change, and the chat it was in", async () => {
    const { core, coreDocs, agentId, chatId, runId } = await setup()
    await coreDocs.create({ userId: "alice", agentId }, "/memories/USER.md", "Short answers.", {
      agentId,
      runId,
    })
    await core.memory.save("alice", { path: "/memories/USER.md" }, "Very short answers.", 1)

    expect(await core.memory.history("alice", { path: "/memories/USER.md" })).toMatchObject([
      { version: 2, agentId: null, agentName: null, chatId: null },
      { version: 1, agentId, agentName: "Assistant", chatId },
    ])
  })

  it("lists every document, with whose own it is", async () => {
    const { core, agentId } = await setup()
    await core.memory.create("alice", { path: "/memories/USER.md" }, "shared")
    await core.memory.create("alice", { path: "/memories/agent/AGENT.md", agentId }, "own")

    expect(await core.memory.list("alice")).toMatchObject([
      { path: "/memories/USER.md", agentId: null, agentName: null },
      { path: "/memories/agent/AGENT.md", agentId, agentName: "Assistant" },
    ])
  })

  it("forgets the chat once it's deleted, and keeps the change", async () => {
    const { core, coreDocs, agentId, chatId, runId } = await setup()
    await coreDocs.create({ userId: "alice", agentId }, "/memories/USER.md", "Short answers.", {
      agentId,
      runId,
    })

    await core.chats.remove("alice", chatId)

    expect(await core.memory.history("alice", { path: "/memories/USER.md" })).toMatchObject([
      { version: 1, agentName: "Assistant", chatId: null },
    ])
  })

  it("shows the text before and after a version", async () => {
    const { core } = await setup()
    await core.memory.create("alice", { path: "/memories/USER.md" }, "a")
    await core.memory.save("alice", { path: "/memories/USER.md" }, "b", 1)

    expect(await core.memory.version("alice", { path: "/memories/USER.md" }, 1)).toEqual({
      version: 1,
      before: "",
      after: "a",
    })
    expect(await core.memory.version("alice", { path: "/memories/USER.md" }, 2)).toEqual({
      version: 2,
      before: "a",
      after: "b",
    })
  })
})
