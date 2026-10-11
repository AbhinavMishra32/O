/**
 * The memory API (the Memory page), end to end: real routes, real auth, real database.
 */
import { describe, expect, it } from "vitest"
import { signUp } from "./helpers.ts"

const USER = "/api/memory/document?path=%2Fmemories%2FUSER.md"

describe("memory API", () => {
  it("creates, lists, reads, edits and deletes a shared document, with its history", async () => {
    const alice = await signUp("alice-memory@example.com")

    expect((await (await alice("GET", "/api/memory")).json()).documents).toEqual([])

    const created = await alice("POST", "/api/memory/document", {
      path: "/memories/USER.md",
      content: "Short answers.",
    })
    expect(created.status).toBe(204)

    const list = await (await alice("GET", "/api/memory")).json()
    expect(list.documents).toMatchObject([
      { path: "/memories/USER.md", agentId: null, version: 1, deleted: false },
    ])

    const document = await (await alice("GET", USER)).json()
    expect(document).toMatchObject({ content: "Short answers.", version: 1 })

    const saved = await alice("PUT", "/api/memory/document", {
      path: "/memories/USER.md",
      content: "Very short answers.",
      version: 1,
    })
    expect(saved.status).toBe(204)

    // An edit from an old version is refused.
    const stale = await alice("PUT", "/api/memory/document", {
      path: "/memories/USER.md",
      content: "x",
      version: 1,
    })
    expect(stale.status).toBe(409)

    const history = await (await alice("GET", "/api/memory/history?path=%2Fmemories%2FUSER.md")).json()
    expect(history.changes).toMatchObject([
      { version: 2, operation: "edit", agentId: null, added: 1, removed: 1 },
      { version: 1, operation: "create", agentId: null, added: 1, removed: 0 },
    ])

    const version = await (
      await alice("GET", "/api/memory/version?path=%2Fmemories%2FUSER.md&version=2")
    ).json()
    expect(version).toEqual({ version: 2, before: "Short answers.", after: "Very short answers." })

    expect((await alice("DELETE", USER)).status).toBe(204)
    expect((await alice("GET", USER)).status).toBe(404)
    expect((await (await alice("GET", "/api/memory")).json()).documents).toMatchObject([{ deleted: true }])

    expect(
      (await alice("POST", "/api/memory/restore", { path: "/memories/USER.md", version: 2 })).status,
    ).toBe(204)
    expect((await (await alice("GET", USER)).json()).content).toBe("Very short answers.")

    expect(
      (await alice("POST", "/api/memory/redact", { path: "/memories/USER.md", text: "Very" })).status,
    ).toBe(204)
    expect((await (await alice("GET", USER)).json()).content).toBe("[redacted] short answers.")
  })

  it("reaches an agent's own documents through that agent, and checks paths", async () => {
    const alice = await signUp("alice-own@example.com")
    const agent = await (await alice("POST", "/api/agents", { name: "Researcher" })).json()

    const created = await alice("POST", "/api/memory/document", {
      path: "/memories/agent/AGENT.md",
      agentId: agent.id,
      content: "Cite sources.",
    })
    expect(created.status).toBe(204)

    const list = await (await alice("GET", "/api/memory")).json()
    expect(list.documents).toMatchObject([
      { path: "/memories/agent/AGENT.md", agentId: agent.id, agentName: "Researcher" },
    ])

    const withoutAgent = await alice("GET", "/api/memory/document?path=%2Fmemories%2Fagent%2FAGENT.md")
    expect(withoutAgent.status).toBe(400)

    const badPath = await alice("POST", "/api/memory/document", { path: "/etc/passwd", content: "x" })
    expect(badPath.status).toBe(400)
  })

  it("keeps each user's memory to themselves", async () => {
    const alice = await signUp("alice-private-memory@example.com")
    const bob = await signUp("bob-private-memory@example.com")
    const agent = await (await alice("POST", "/api/agents", { name: "Researcher" })).json()
    await alice("POST", "/api/memory/document", { path: "/memories/USER.md", content: "private" })
    await alice("POST", "/api/memory/document", {
      path: "/memories/agent/AGENT.md",
      agentId: agent.id,
      content: "own",
    })

    expect((await (await bob("GET", "/api/memory")).json()).documents).toEqual([])
    expect((await bob("GET", USER)).status).toBe(404)
    const own = `/api/memory/document?path=%2Fmemories%2Fagent%2FAGENT.md&agentId=${agent.id}`
    expect((await bob("GET", own)).status).toBe(404)
    expect((await bob("DELETE", own)).status).toBe(404)

    // Untouched for Alice.
    expect((await (await alice("GET", USER)).json()).content).toBe("private")
  })
})
