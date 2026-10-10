import { schema } from "@app/db"
import { describe, expect, it } from "vitest"
import { MAX_MEMORY_BYTES } from "../src/agents/memory.ts"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = createTestCore()
  const agent = await core.agents.create("alice", { name: "Researcher" })
  return { core, agentId: agent.id }
}

describe("agent memory", () => {
  it("starts empty", async () => {
    const { core, agentId } = await setup()

    expect(core.memory.list("alice", agentId)).toEqual([])
  })

  it("writes, lists, reads, replaces and removes documents", async () => {
    const { core, agentId } = await setup()

    core.memory.write("alice", agentId, "user.md", "Alice prefers short answers.")
    core.memory.write("alice", agentId, "projects.md", "Working on O.")
    core.memory.write("alice", agentId, "user.md", "Alice prefers very short answers.")

    const names = core.memory.list("alice", agentId).map((document) => document.name)
    expect(names).toEqual(["projects.md", "user.md"])
    expect(core.memory.read("alice", agentId, "user.md").content).toBe("Alice prefers very short answers.")

    core.memory.remove("alice", agentId, "projects.md")
    expect(core.memory.list("alice", agentId).map((document) => document.name)).toEqual(["user.md"])
  })

  it("checks names and sizes", async () => {
    const { core, agentId } = await setup()

    expect(() => core.memory.write("alice", agentId, "../secrets", "x")).toThrow("Memory names can use")
    expect(() => core.memory.write("alice", agentId, ".hidden", "x")).toThrow("Memory names can use")
    expect(() => core.memory.write("alice", agentId, "big.md", "x".repeat(MAX_MEMORY_BYTES + 1))).toThrow(
      "too long",
    )
  })

  it("is only reachable by the agent's owner", async () => {
    const { core, agentId } = await setup()
    core.memory.write("alice", agentId, "user.md", "private")

    expect(() => core.memory.list("bob", agentId)).toThrow("Agent not found")
    expect(() => core.memory.read("bob", agentId, "user.md")).toThrow("Agent not found")
    expect(() => core.memory.write("bob", agentId, "user.md", "x")).toThrow("Agent not found")
    expect(() => core.memory.remove("bob", agentId, "user.md")).toThrow("Agent not found")
  })

  it("is deleted with the agent", async () => {
    const { core, agentId } = await setup()
    core.memory.write("alice", agentId, "user.md", "something")

    core.agents.remove("alice", agentId)

    expect(core.db.select().from(schema.memoryDocument).all()).toEqual([])
  })
})
