/**
 * The agents API, end to end: real routes, real auth, real database.
 */
import { describe, expect, it } from "vitest"
import { signUp } from "./helpers.ts"

describe("agents API", () => {
  it("creates, lists, changes and deletes an agent", async () => {
    const alice = await signUp("alice-agents@example.com", "Alice")

    const created = await alice("POST", "/api/agents", { name: "Researcher", job: "Find papers." })
    expect(created.status).toBe(201)
    const agent = await created.json()
    expect(agent).toMatchObject({ name: "Researcher", job: "Find papers.", status: "idle" })
    expect(typeof agent.createdAt).toBe("number")

    const list = await (await alice("GET", "/api/agents")).json()
    expect(list.agents.map((a: { name: string }) => a.name)).toEqual(["Researcher"])

    const renamed = await alice("PATCH", `/api/agents/${agent.id}`, { name: "Scholar" })
    expect((await renamed.json()).name).toBe("Scholar")

    expect((await alice("DELETE", `/api/agents/${agent.id}`)).status).toBe(204)
    expect((await alice("GET", `/api/agents/${agent.id}`)).status).toBe(404)
  })

  it("reads and writes the agent's files", async () => {
    const alice = await signUp("alice-files@example.com", "Alice")
    const agent = await (await alice("POST", "/api/agents", { name: "Researcher" })).json()

    const soul = await (await alice("GET", `/api/agents/${agent.id}/files/SOUL.md`)).json()
    expect(soul.content).toContain("You are Researcher, one of Alice's agents.")

    const write = await alice("PUT", `/api/agents/${agent.id}/files/MEMORY.md`, { content: "Remember this." })
    expect(write.status).toBe(204)
    const memory = await (await alice("GET", `/api/agents/${agent.id}/files/MEMORY.md`)).json()
    expect(memory.content).toBe("Remember this.")

    const unknown = await alice("GET", `/api/agents/${agent.id}/files/secrets.json`)
    expect(unknown.status).toBe(404)
  })

  it("answers 409 for a duplicate name and 400 for a bad one", async () => {
    const alice = await signUp("alice-names@example.com")
    await alice("POST", "/api/agents", { name: "Researcher" })

    const duplicate = await alice("POST", "/api/agents", { name: "researcher" })
    expect(duplicate.status).toBe(409)
    expect(await duplicate.json()).toEqual({ error: "You already have an agent called Researcher" })

    const empty = await alice("POST", "/api/agents", { name: " " })
    expect(empty.status).toBe(400)
    expect(await empty.json()).toEqual({ error: "Give the agent a name" })
  })

  it("keeps each user's agents to themselves", async () => {
    const alice = await signUp("alice-private@example.com")
    const bob = await signUp("bob-private@example.com")
    const agent = await (await alice("POST", "/api/agents", { name: "Researcher" })).json()

    expect((await (await bob("GET", "/api/agents")).json()).agents).toEqual([])
    expect((await bob("GET", `/api/agents/${agent.id}`)).status).toBe(404)
    expect((await bob("PATCH", `/api/agents/${agent.id}`, { name: "Mine" })).status).toBe(404)
    expect((await bob("GET", `/api/agents/${agent.id}/files/SOUL.md`)).status).toBe(404)
    expect((await bob("PUT", `/api/agents/${agent.id}/files/SOUL.md`, { content: "x" })).status).toBe(404)
    expect((await bob("DELETE", `/api/agents/${agent.id}`)).status).toBe(404)

    // Still there, unchanged, for Alice.
    expect((await (await alice("GET", `/api/agents/${agent.id}`)).json()).name).toBe("Researcher")
  })
})
