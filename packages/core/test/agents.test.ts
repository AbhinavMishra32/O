import { describe, expect, it } from "vitest"
import { createTestCore } from "./helpers.ts"

/** A test core where alice has an Anthropic key, so she has models to choose from. */
async function setup() {
  const core = await createTestCore()
  await core.models.saveApiKey("alice", "anthropic", "sk-ant-test-12345678")
  const model = (await core.models.available("alice"))[0]
  if (!model) {
    throw new Error("expected Anthropic models")
  }
  return { core, model }
}

describe("creating agents", () => {
  it("saves exactly what the user wrote", async () => {
    const { core, model } = await setup()

    const agent = await core.agents.create("alice", {
      name: "Researcher",
      description: "Finds and summarises papers.",
      instructions: "You are a careful researcher. Cite sources.",
      provider: model.provider,
      model: model.id,
    })

    expect(agent).toMatchObject({
      name: "Researcher",
      description: "Finds and summarises papers.",
      instructions: "You are a careful researcher. Cite sources.",
      provider: model.provider,
      model: model.id,
    })
  })

  it("only needs a name; everything else starts empty", async () => {
    const { core } = await setup()

    const agent = await core.agents.create("alice", { name: "Helper" })

    expect(agent).toMatchObject({ description: "", instructions: "", provider: null, model: null })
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
    const { core, model } = await setup()
    const input = { name: "Twin", provider: model.provider, model: model.id }

    // Both requests pass the "is the name free?" check before either has saved,
    // so it's the database's unique index that stops the second one.
    const results = await Promise.allSettled([
      core.agents.create("alice", input),
      core.agents.create("alice", input),
    ])

    const created = results.filter((result) => result.status === "fulfilled")
    const refused = results.filter((result) => result.status === "rejected")
    expect(created).toHaveLength(1)
    expect(refused).toHaveLength(1)
    expect(String(refused[0]?.reason)).toContain("already have an agent called Twin")
    expect(await core.agents.list("alice")).toHaveLength(1)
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

    expect((await core.agents.list("alice")).map((agent) => agent.name)).toEqual(["Researcher"])
    expect((await core.agents.list("bob")).map((agent) => agent.name)).toEqual(["Writer"])

    await expect(core.agents.get("bob", alices.id)).rejects.toThrow("Agent not found")
    await expect(core.agents.update("bob", alices.id, { name: "Mine now" })).rejects.toThrow(
      "Agent not found",
    )
    await expect(core.agents.remove("bob", alices.id)).rejects.toThrow("Agent not found")

    expect((await core.agents.get("alice", alices.id)).name).toBe("Researcher")
  })
})

describe("changing and deleting agents", () => {
  it("changes name, description and instructions", async () => {
    const { core } = await setup()
    const agent = await core.agents.create("alice", { name: "Researcher" })

    const updated = await core.agents.update("alice", agent.id, {
      name: "Scholar",
      description: "Reads a lot.",
      instructions: "Be brief.",
    })

    expect(updated).toMatchObject({ name: "Scholar", description: "Reads a lot.", instructions: "Be brief." })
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

  it("deletes an agent", async () => {
    const { core } = await setup()
    const agent = await core.agents.create("alice", { name: "Researcher" })

    await core.agents.remove("alice", agent.id)

    expect(await core.agents.list("alice")).toEqual([])
  })
})
