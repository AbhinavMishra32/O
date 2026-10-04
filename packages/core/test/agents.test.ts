import { schema } from "@app/db"
import { describe, expect, it } from "vitest"
import { createTestCore } from "./helpers.ts"

/** A test core where alice has an Anthropic key and a default model. */
async function setup() {
  const core = createTestCore()
  await core.models.saveApiKey("alice", "anthropic", "sk-ant-test-12345678")
  const firstModel = (await core.models.available("alice"))[0]
  if (!firstModel) {
    throw new Error("expected Anthropic models")
  }
  core.settings.setDefaultModel("alice", firstModel.provider, firstModel.id)
  return { core, defaultModel: firstModel }
}

describe("creating agents", () => {
  it("creates an agent with starter files and the user's default model", async () => {
    const { core, defaultModel } = await setup()

    const agent = await core.agents.create("alice", { name: "Researcher", job: "Find papers." })

    expect(agent).toMatchObject({
      name: "Researcher",
      job: "Find papers.",
      provider: defaultModel.provider,
      model: defaultModel.id,
      status: "idle",
    })
    const soul = await core.agents.readFile("alice", agent.id, "SOUL.md")
    expect(soul).toContain("You are Researcher, one of Alice's agents.")
    expect(await core.agents.readFile("alice", agent.id, "USER.md")).toContain("# About Alice")
  })

  it("creates an agent without a model when the user has none", async () => {
    const { core } = await setup()

    const agent = await core.agents.create("bob", { name: "Helper" })

    expect(agent.provider).toBeNull()
    expect(agent.model).toBeNull()
  })

  it("checks names", async () => {
    const { core } = await setup()

    await expect(core.agents.create("alice", { name: "  " })).rejects.toThrow("Give the agent a name")
    await expect(core.agents.create("alice", { name: "x".repeat(41) })).rejects.toThrow("at most 40")
    await expect(core.agents.create("alice", { name: "<script>" })).rejects.toThrow("Names can use")
    expect((await core.agents.create("alice", { name: "Café Bot 2" })).name).toBe("Café Bot 2")
  })

  it("refuses a second agent with the same name for the same user, ignoring case", async () => {
    const { core } = await setup()
    await core.agents.create("alice", { name: "Researcher" })

    await expect(core.agents.create("alice", { name: "researcher" })).rejects.toThrow(
      "You already have an agent called Researcher",
    )
    // Another user can use the same name.
    expect((await core.agents.create("bob", { name: "Researcher" })).name).toBe("Researcher")
  })

  it("refuses the same name even when two requests arrive at the same moment", async () => {
    const { core } = await setup()

    // Both requests pass the "is the name free?" check before either has saved,
    // so it's the database's unique index that stops the second one.
    const results = await Promise.allSettled([
      core.agents.create("alice", { name: "Twin" }),
      core.agents.create("alice", { name: "Twin" }),
    ])

    const created = results.filter((result) => result.status === "fulfilled")
    const refused = results.filter((result) => result.status === "rejected")
    expect(created).toHaveLength(1)
    expect(refused).toHaveLength(1)
    expect(String(refused[0]?.reason)).toContain("already have an agent called Twin")
    expect(core.agents.list("alice")).toHaveLength(1)
  })

  it("refuses a model the user can't use", async () => {
    const { core } = await setup()

    await expect(
      core.agents.create("alice", { name: "Coder", provider: "openai", model: "gpt-5" }),
    ).rejects.toThrow("isn't available")
    await expect(core.agents.create("alice", { name: "Coder", provider: "anthropic" })).rejects.toThrow(
      "both a provider and a model",
    )
  })
})

describe("one user's agents are invisible to another", () => {
  it("lists, gets, changes and deletes only your own agents", async () => {
    const { core } = await setup()
    const alices = await core.agents.create("alice", { name: "Researcher" })
    await core.agents.create("bob", { name: "Writer" })

    expect(core.agents.list("alice").map((agent) => agent.name)).toEqual(["Researcher"])
    expect(core.agents.list("bob").map((agent) => agent.name)).toEqual(["Writer"])

    expect(() => core.agents.get("bob", alices.id)).toThrow("Agent not found")
    await expect(core.agents.update("bob", alices.id, { name: "Mine now" })).rejects.toThrow(
      "Agent not found",
    )
    await expect(core.agents.readFile("bob", alices.id, "SOUL.md")).rejects.toThrow("Agent not found")
    await expect(core.agents.writeFile("bob", alices.id, "SOUL.md", "hacked")).rejects.toThrow(
      "Agent not found",
    )
    expect(() => core.agents.remove("bob", alices.id)).toThrow("Agent not found")

    expect(core.agents.get("alice", alices.id).name).toBe("Researcher")
  })
})

describe("changing and deleting agents", () => {
  it("renames an agent and changes its job", async () => {
    const { core } = await setup()
    const agent = await core.agents.create("alice", { name: "Researcher" })

    const updated = await core.agents.update("alice", agent.id, { name: "Scholar", job: "Reads a lot." })

    expect(updated).toMatchObject({ name: "Scholar", job: "Reads a lot." })
  })

  it("allows changing only the case of a name, but not taking another agent's name", async () => {
    const { core } = await setup()
    const researcher = await core.agents.create("alice", { name: "Researcher" })
    await core.agents.create("alice", { name: "Writer" })

    expect((await core.agents.update("alice", researcher.id, { name: "RESEARCHER" })).name).toBe("RESEARCHER")
    await expect(core.agents.update("alice", researcher.id, { name: "writer" })).rejects.toThrow(
      "already have an agent called Writer",
    )
  })

  it("edits a file", async () => {
    const { core } = await setup()
    const agent = await core.agents.create("alice", { name: "Researcher" })

    await core.agents.writeFile("alice", agent.id, "MEMORY.md", "Alice prefers short answers.\n")

    expect(await core.agents.readFile("alice", agent.id, "MEMORY.md")).toBe("Alice prefers short answers.\n")
  })

  it("deletes an agent together with its files", async () => {
    const { core } = await setup()
    const agent = await core.agents.create("alice", { name: "Researcher" })

    core.agents.remove("alice", agent.id)

    expect(core.agents.list("alice")).toEqual([])
    expect(core.db.select().from(schema.agentFile).all()).toEqual([])
  })
})
