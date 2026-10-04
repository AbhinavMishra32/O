/**
 * The agents and memory API, end to end: real routes, real auth, real database.
 */
import { describe, expect, it } from "vitest"
import { signUp } from "./helpers.ts"

describe("agents API", () => {
  it("creates, lists, changes and deletes an agent", async () => {
    const alice = await signUp("alice-agents@example.com", "Alice")

    const created = await alice("POST", "/api/agents", {
      name: "Researcher",
      description: "Finds papers.",
      instructions: "Cite your sources.",
    })
    expect(created.status).toBe(201)
    const agent = await created.json()
    expect(agent).toMatchObject({
      name: "Researcher",
      description: "Finds papers.",
      instructions: "Cite your sources.",
      provider: null,
      model: null,
    })
    expect(typeof agent.createdAt).toBe("number")

    const list = await (await alice("GET", "/api/agents")).json()
    expect(list.agents.map((a: { name: string }) => a.name)).toEqual(["Researcher"])

    const renamed = await alice("PATCH", `/api/agents/${agent.id}`, { name: "Scholar" })
    expect((await renamed.json()).name).toBe("Scholar")

    expect((await alice("DELETE", `/api/agents/${agent.id}`)).status).toBe(204)
    expect((await alice("GET", `/api/agents/${agent.id}`)).status).toBe(404)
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
})

describe("memory API", () => {
  it("writes, lists, reads and deletes memory documents", async () => {
    const alice = await signUp("alice-memory@example.com")
    const agent = await (await alice("POST", "/api/agents", { name: "Researcher" })).json()
    const memory = `/api/agents/${agent.id}/memory`

    expect((await (await alice("GET", memory)).json()).documents).toEqual([])

    expect((await alice("PUT", `${memory}/user.md`, { content: "Likes short answers." })).status).toBe(204)

    const list = await (await alice("GET", memory)).json()
    expect(list.documents).toMatchObject([{ name: "user.md", bytes: 20 }])

    const document = await (await alice("GET", `${memory}/user.md`)).json()
    expect(document).toMatchObject({ name: "user.md", content: "Likes short answers." })

    expect((await alice("DELETE", `${memory}/user.md`)).status).toBe(204)
    expect((await alice("GET", `${memory}/user.md`)).status).toBe(404)

    const badName = await alice("PUT", `${memory}/.secret`, { content: "x" })
    expect(badName.status).toBe(400)
  })
})

describe("privacy", () => {
  it("keeps each user's agents and memory to themselves", async () => {
    const alice = await signUp("alice-private@example.com")
    const bob = await signUp("bob-private@example.com")
    const agent = await (await alice("POST", "/api/agents", { name: "Researcher" })).json()
    await alice("PUT", `/api/agents/${agent.id}/memory/user.md`, { content: "private" })

    expect((await (await bob("GET", "/api/agents")).json()).agents).toEqual([])
    expect((await bob("GET", `/api/agents/${agent.id}`)).status).toBe(404)
    expect((await bob("PATCH", `/api/agents/${agent.id}`, { name: "Mine" })).status).toBe(404)
    expect((await bob("DELETE", `/api/agents/${agent.id}`)).status).toBe(404)
    expect((await bob("GET", `/api/agents/${agent.id}/memory`)).status).toBe(404)
    expect((await bob("GET", `/api/agents/${agent.id}/memory/user.md`)).status).toBe(404)
    expect((await bob("PUT", `/api/agents/${agent.id}/memory/user.md`, { content: "x" })).status).toBe(404)
    expect((await bob("DELETE", `/api/agents/${agent.id}/memory/user.md`)).status).toBe(404)

    // Untouched for Alice.
    const document = await (await alice("GET", `/api/agents/${agent.id}/memory/user.md`)).json()
    expect(document.content).toBe("private")
  })
})
