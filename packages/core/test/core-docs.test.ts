/**
 * Core documents (@app/memory's CoreDocsPart) on a real database: shared and
 * private documents, every change a version kept as a diff, restore,
 * redact, forget.
 *
 * Here rather than in packages/memory because the tables need users and
 * agents, which core's test setup makes.
 */
import { schema } from "@app/db"
import { BY_YOU, CoreDocsPart, MAX_DOCUMENT_BYTES, type Scope } from "@app/memory"
import { describe, expect, it } from "vitest"
import { countChanges, diffOf } from "../../memory/src/parts/changes.ts"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = createTestCore()
  const assistant = await core.agents.create("alice", { name: "Assistant" })
  const researcher = await core.agents.create("alice", { name: "Researcher" })
  const coreDocs = new CoreDocsPart(core.db)

  const asAssistant: Scope = { userId: "alice", agentId: assistant.id }
  const asResearcher: Scope = { userId: "alice", agentId: researcher.id }
  // The Assistant, in a chat.
  const byAssistant = { agentId: assistant.id, runId: "run-1", reason: "you told me" }
  return { core, coreDocs, asAssistant, asResearcher, byAssistant }
}

describe("core documents", () => {
  it("shares documents with all your agents, and keeps /memories/agent/ to one", async () => {
    const { coreDocs, asAssistant, asResearcher, byAssistant } = await setup()

    coreDocs.create(asAssistant, "/memories/USER.md", "Short answers.", byAssistant)
    coreDocs.create(asAssistant, "/memories/agent/AGENT.md", "Cite sources.", byAssistant)

    expect(coreDocs.view(asResearcher, "/memories/USER.md").content).toBe("Short answers.")
    expect(() => coreDocs.view(asResearcher, "/memories/agent/AGENT.md")).toThrow("No document at")

    const paths = coreDocs.list(asAssistant).map((document) => [document.path, document.shared])
    expect(paths).toEqual([
      ["/memories/USER.md", true],
      ["/memories/agent/AGENT.md", false],
    ])
    expect(coreDocs.list(asResearcher).map((document) => document.path)).toEqual(["/memories/USER.md"])
  })

  it("gives each agent its own /memories/agent/ at the same path", async () => {
    const { coreDocs, asAssistant, asResearcher, byAssistant } = await setup()

    coreDocs.create(asAssistant, "/memories/agent/AGENT.md", "Assistant's", byAssistant)
    coreDocs.create(asResearcher, "/memories/agent/AGENT.md", "Researcher's", byAssistant)

    expect(coreDocs.view(asAssistant, "/memories/agent/AGENT.md").content).toBe("Assistant's")
    expect(coreDocs.view(asResearcher, "/memories/agent/AGENT.md").content).toBe("Researcher's")
  })

  it("never shows one user's documents to another", async () => {
    const { coreDocs, asAssistant, byAssistant } = await setup()
    coreDocs.create(asAssistant, "/memories/USER.md", "Alice's", byAssistant)

    const asBob: Scope = { userId: "bob", agentId: asAssistant.agentId }
    expect(coreDocs.list(asBob)).toEqual([])
    expect(() => coreDocs.view(asBob, "/memories/USER.md")).toThrow("No document at")
  })

  it("makes every change a version: what kind, by which agent, in which run, and why", async () => {
    const { coreDocs, asAssistant, byAssistant } = await setup()
    const path = "/memories/USER.md"

    coreDocs.create(asAssistant, path, "## Preferences\n- Short answers.", byAssistant)
    coreDocs.insert(asAssistant, path, 2, "- No emoji.", { agentId: asAssistant.agentId })
    coreDocs.replace(asAssistant, path, "## Preferences\n- Very short answers.\n- No emoji.", 2)

    expect(coreDocs.view(asAssistant, path)).toMatchObject({
      content: "## Preferences\n- Very short answers.\n- No emoji.",
      version: 3,
    })
    const history = coreDocs.history(asAssistant, path)
    const who = history.map((version) => [
      version.version,
      version.operation,
      version.agentId,
      version.runId,
      version.reason,
    ])
    expect(who).toEqual([
      [3, "edit", null, null, ""],
      [2, "edit", asAssistant.agentId, null, ""],
      [1, "create", asAssistant.agentId, "run-1", "you told me"],
    ])
  })

  it("keeps the lines that changed, not copies, and rebuilds any version from them", async () => {
    const { core, coreDocs, asAssistant, byAssistant } = await setup()
    const path = "/memories/USER.md"
    coreDocs.create(asAssistant, path, "a\nb\nc", byAssistant)
    coreDocs.strReplace(asAssistant, path, "b", "B", byAssistant)

    // The edit keeps a diff: "b" removed, "B" added.
    const edit = coreDocs.history(asAssistant, path)[0]
    expect(edit?.patch).toContain("-b")
    expect(edit?.patch).toContain("+B")
    const rows = core.db.select().from(schema.memoryDocumentVersion).all()
    expect(rows.map((row) => [row.operation, row.content === null, row.patch === null])).toEqual([
      ["create", false, true],
      ["edit", true, false],
    ])

    expect(coreDocs.viewVersion(asAssistant, path, 1)).toBe("a\nb\nc")
    expect(coreDocs.viewVersion(asAssistant, path, 2)).toBe("a\nB\nc")
  })

  it("replaces text only when it appears exactly once", async () => {
    const { coreDocs, asAssistant, byAssistant } = await setup()
    const path = "/memories/USER.md"
    coreDocs.create(asAssistant, path, "- yes\n- yes", byAssistant)

    expect(() => coreDocs.strReplace(asAssistant, path, "- no", "x", byAssistant)).toThrow("isn't in")
    expect(() => coreDocs.strReplace(asAssistant, path, "- yes", "x", byAssistant)).toThrow("appears 2 times")
    expect(coreDocs.view(asAssistant, path).version).toBe(1)
  })

  it("inserts at the top, between lines and at the end, and refuses lines that aren't there", async () => {
    const { coreDocs, asAssistant, byAssistant } = await setup()
    const path = "/memories/GOALS.md"
    coreDocs.create(asAssistant, path, "b", byAssistant)

    coreDocs.insert(asAssistant, path, 0, "a", byAssistant)
    coreDocs.insert(asAssistant, path, 2, "c", byAssistant)

    expect(coreDocs.view(asAssistant, path).content).toBe("a\nb\nc")
    expect(() => coreDocs.insert(asAssistant, path, 9, "x", byAssistant)).toThrow("has 3 lines")
  })

  it("refuses an edit from the app when an agent wrote a newer version meanwhile", async () => {
    const { coreDocs, asAssistant, byAssistant } = await setup()
    const path = "/memories/USER.md"
    coreDocs.create(asAssistant, path, "v1", byAssistant)
    const opened = coreDocs.view(asAssistant, path)

    coreDocs.strReplace(asAssistant, path, "v1", "v2", byAssistant)

    expect(() => coreDocs.replace(asAssistant, path, "my edit", opened.version)).toThrow(
      "changed while you were editing",
    )
    coreDocs.replace(asAssistant, path, "my edit", 2)
    expect(coreDocs.history(asAssistant, path)[0]).toMatchObject({ version: 3, agentId: null })
    expect(coreDocs.viewVersion(asAssistant, path, 3)).toBe("my edit")
  })

  it("keeps a deleted document's history, and brings it back", async () => {
    const { coreDocs, asAssistant, byAssistant } = await setup()
    const path = "/memories/PROJECTS.md"
    coreDocs.create(asAssistant, path, "O", byAssistant)

    coreDocs.delete(asAssistant, path, BY_YOU)
    expect(coreDocs.list(asAssistant)).toEqual([])
    expect(() => coreDocs.view(asAssistant, path)).toThrow("No document at")
    expect(coreDocs.history(asAssistant, path)[0]).toMatchObject({
      version: 2,
      operation: "delete",
      agentId: null,
    })
    expect(coreDocs.viewVersion(asAssistant, path, 2)).toBe("")

    coreDocs.restore(asAssistant, path, 1)
    expect(coreDocs.view(asAssistant, path)).toMatchObject({ content: "O", version: 3 })
    expect(coreDocs.history(asAssistant, path)[0]).toMatchObject({
      operation: "restore",
      agentId: null,
      reason: "Restored version 1",
    })
  })

  it("creates a document again where a deleted one was, continuing its history", async () => {
    const { coreDocs, asAssistant, byAssistant } = await setup()
    const path = "/memories/PROJECTS.md"
    coreDocs.create(asAssistant, path, "old", byAssistant)
    coreDocs.delete(asAssistant, path, byAssistant)

    coreDocs.create(asAssistant, path, "new", byAssistant)

    expect(coreDocs.view(asAssistant, path)).toMatchObject({ content: "new", version: 3 })
    expect(() => coreDocs.create(asAssistant, path, "again", byAssistant)).toThrow("already exists")
  })

  it("renames with the history, between shared and private too", async () => {
    const { coreDocs, asAssistant, asResearcher, byAssistant } = await setup()
    coreDocs.create(asAssistant, "/memories/agent/notes.md", "Berlin", byAssistant)

    coreDocs.rename(asAssistant, "/memories/agent/notes.md", "/memories/PLACES.md", byAssistant)

    expect(coreDocs.view(asResearcher, "/memories/PLACES.md")).toMatchObject({
      content: "Berlin",
      version: 2,
    })
    const history = coreDocs.history(asAssistant, "/memories/PLACES.md")
    expect(history.map((version) => [version.operation, version.path, version.reason])).toEqual([
      ["rename", "/memories/PLACES.md", "you told me"],
      ["create", "/memories/agent/notes.md", "you told me"],
    ])
    expect(() => coreDocs.view(asAssistant, "/memories/agent/notes.md")).toThrow("No document at")
  })

  it("checks paths and sizes", async () => {
    const { coreDocs, asAssistant, byAssistant } = await setup()

    for (const path of [
      "USER.md",
      "/etc/passwd",
      "/memories/../USER.md",
      "/memories/.hidden",
      "/memories/agent",
      "/memories/a/b/c/d/e.md",
    ]) {
      expect(() => coreDocs.create(asAssistant, path, "x", byAssistant)).toThrow()
    }
    expect(() =>
      coreDocs.create(asAssistant, "/memories/big.md", "x".repeat(MAX_DOCUMENT_BYTES + 1), byAssistant),
    ).toThrow("too long")
    expect(coreDocs.list(asAssistant)).toEqual([])
  })

  it("takes text out of the document and every version, keeping who changed what", async () => {
    const { core, coreDocs, asAssistant, byAssistant } = await setup()
    const path = "/memories/USER.md"
    coreDocs.create(asAssistant, path, "Lives at 12 Elm St.", byAssistant)
    coreDocs.strReplace(asAssistant, path, "Lives at 12 Elm St.", "Lives at 12 Elm St, Berlin.", byAssistant)
    coreDocs.strReplace(asAssistant, path, "Lives at 12 Elm St, Berlin.", "Lives in Berlin.", byAssistant)

    coreDocs.redact(asAssistant, path, "12 Elm St", BY_YOU)

    expect(coreDocs.view(asAssistant, path)).toMatchObject({ content: "Lives in Berlin.", version: 4 })
    expect(coreDocs.viewVersion(asAssistant, path, 1)).toBe("Lives at [redacted].")
    expect(coreDocs.viewVersion(asAssistant, path, 2)).toBe("Lives at [redacted], Berlin.")
    expect(coreDocs.viewVersion(asAssistant, path, 3)).toBe("Lives in Berlin.")

    // Nowhere in the history any more, in the kept text or the diffs.
    const rows = core.db.select().from(schema.memoryDocumentVersion).all()
    expect(JSON.stringify(rows)).not.toContain("Elm")
    expect(rows.map((row) => row.operation)).toEqual(["create", "edit", "edit", "redact"])

    expect(() => coreDocs.redact(asAssistant, path, "Elm", BY_YOU)).toThrow("isn't in")
  })

  it("forgets a document for good, or everything", async () => {
    const { core, coreDocs, asAssistant, byAssistant } = await setup()
    coreDocs.create(asAssistant, "/memories/USER.md", "a", byAssistant)
    coreDocs.create(asAssistant, "/memories/agent/AGENT.md", "b", byAssistant)

    await coreDocs.forget(asAssistant, { itemId: "/memories/USER.md" })
    expect(() => coreDocs.history(asAssistant, "/memories/USER.md")).toThrow("No document at")

    await coreDocs.forget(asAssistant, { everything: true })
    expect(core.db.select().from(schema.memoryDocument).all()).toEqual([])
    expect(core.db.select().from(schema.memoryDocumentVersion).all()).toEqual([])
  })

  it("deletes an agent's own documents with it, and keeps the shared ones", async () => {
    const { core, coreDocs, asAssistant, asResearcher, byAssistant } = await setup()
    coreDocs.create(asAssistant, "/memories/USER.md", "shared", byAssistant)
    coreDocs.create(asAssistant, "/memories/agent/AGENT.md", "own", byAssistant)

    core.agents.remove("alice", asAssistant.agentId)

    expect(coreDocs.list(asResearcher).map((document) => document.path)).toEqual(["/memories/USER.md"])
    expect(core.db.select().from(schema.memoryDocument).all()).toHaveLength(1)
  })
})

describe("counting a change's lines", () => {
  it("counts lines added and removed, and not the old last line getting its newline", () => {
    expect(countChanges(diffOf("a\nb", "a\nb\nc"))).toEqual({ added: 1, removed: 0 })
    expect(countChanges(diffOf("a\nb", "a\nB"))).toEqual({ added: 1, removed: 1 })
    expect(countChanges(diffOf("", "a\nb"))).toEqual({ added: 2, removed: 0 })
    expect(countChanges(diffOf("a\nb", ""))).toEqual({ added: 0, removed: 2 })
    expect(countChanges(diffOf("a\nb\n", "a\nb\nc\n"))).toEqual({ added: 1, removed: 0 })
    // Lines that start like a diff header are still lines.
    expect(countChanges(diffOf("x\n++y", "x\n++y\nz"))).toEqual({ added: 1, removed: 0 })
  })
})
