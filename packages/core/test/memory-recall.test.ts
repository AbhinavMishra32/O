/**
 * Recall: which documents go into the turn, in what order, within the
 * budget, and how they read in the system prompt.
 */
import {
  assemble,
  BY_YOU,
  CoreDocsPart,
  estimateTokens,
  formatPinned,
  Memory,
  type MemoryItem,
} from "@app/memory"
import { describe, expect, it } from "vitest"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = await createTestCore()
  const agent = await core.agents.create("alice", { name: "Assistant" })
  const coreDocs = new CoreDocsPart(core.db)
  const memory = new Memory({ coreDocs })
  const scope = { userId: "alice", agentId: agent.id }
  return { coreDocs, memory, scope }
}

function item(id: string, text: string, fields: Partial<MemoryItem> = {}): MemoryItem {
  return { id, part: "test", kind: "document", text, sourceEventIds: [], ...fields }
}

describe("recalling core documents", () => {
  it("pins AGENT.md, USER.md, GOALS.md, PROJECTS.md, then the other shared ones, and lists the rest", async () => {
    const { coreDocs, memory, scope } = await setup()
    for (const path of [
      "/memories/PROJECTS.md",
      "/memories/BOOKS.md",
      "/memories/USER.md",
      "/memories/agent/AGENT.md",
      "/memories/GOALS.md",
      "/memories/PEOPLE/Sam.md",
      "/memories/agent/notes.md",
    ]) {
      await coreDocs.create(scope, path, `about ${path}`, BY_YOU)
    }

    const recalled = await memory.recall(scope, { text: "hi", tokenBudget: 8000 })

    expect(recalled.pinned.map((pinned) => pinned.id)).toEqual([
      "/memories/agent/AGENT.md",
      "/memories/USER.md",
      "/memories/GOALS.md",
      "/memories/PROJECTS.md",
      "/memories/BOOKS.md",
    ])
    expect(recalled.listed).toEqual(["/memories/PEOPLE/Sam.md", "/memories/agent/notes.md"])
  })

  it("lists a document that doesn't fit the budget instead of pinning it", async () => {
    const { coreDocs, memory, scope } = await setup()
    await coreDocs.create(scope, "/memories/USER.md", "short", BY_YOU)
    await coreDocs.create(scope, "/memories/PROJECTS.md", "x".repeat(4000), BY_YOU)

    const recalled = await memory.recall(scope, { text: "hi", tokenBudget: 100 })

    expect(recalled.pinned.map((pinned) => pinned.id)).toEqual(["/memories/USER.md"])
    expect(recalled.listed).toEqual(["/memories/PROJECTS.md"])
    expect(recalled.usedTokens).toBe(estimateTokens("short"))
  })

  it("recalls nothing from no parts", async () => {
    const recalled = await new Memory({}).recall(
      { userId: "alice", agentId: "a" },
      { text: "hi", tokenBudget: 100 },
    )
    expect(recalled).toEqual({ pinned: [], listed: [], found: [], usedTokens: 0 })
  })
})

describe("assemble", () => {
  it("puts what's near the top of any list first, once, within the budget", () => {
    const fromSearch = [item("a", "alpha"), item("b", "beta"), item("c", "gamma")]
    const fromGraph = [item("b", "beta"), item("d", "alpha")]

    const recalled = assemble([fromSearch, fromGraph], 100)

    // b is high in both lists; d says the same as a, so it's dropped.
    expect(recalled.found.map((found) => found.id)).toEqual(["b", "a", "c"])
  })
})

describe("formatPinned", () => {
  it("shows the documents, then the paths of the others", () => {
    const text = formatPinned([item("/memories/USER.md", "- Short answers.\n")], ["/memories/PEOPLE/Sam.md"])

    expect(text).toContain('<document path="/memories/USER.md">\n- Short answers.\n</document>')
    expect(
      text.endsWith(
        "Also in your memory, not shown here (view them when they matter):\n- /memories/PEOPLE/Sam.md",
      ),
    ).toBe(true)
  })

  it("says memory is empty, and how to fill it", () => {
    expect(formatPinned([])).toContain("Nothing yet: you have no memory documents.")
  })
})
