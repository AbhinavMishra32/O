import { schema } from "@app/db"
import { describe, expect, it } from "vitest"
import { AgentFiles, isAgentFileName, MAX_AGENT_FILE_BYTES } from "../src/agents/files.ts"
import { createTestCore } from "./helpers.ts"

/** A test database with one agent, "agent-1", owned by alice. */
function setup() {
  const core = createTestCore()
  core.db.insert(schema.agent).values({ id: "agent-1", userId: "alice", name: "Researcher" }).run()
  return { core, files: new AgentFiles(core.db) }
}

describe("agent files", () => {
  it("writes a file, then reads it back", async () => {
    const { files } = setup()

    await files.write("agent-1", "SOUL.md", "# Researcher\n")
    await files.write("agent-1", "SOUL.md", "# Researcher, edited\n")

    expect(await files.read("agent-1", "SOUL.md")).toBe("# Researcher, edited\n")
  })

  it("says not found for a file that was never written", async () => {
    const { files } = setup()

    await expect(files.read("agent-1", "MEMORY.md")).rejects.toThrow("not found")
  })

  it("refuses files that are too long", async () => {
    const { files } = setup()
    const tooLong = "x".repeat(MAX_AGENT_FILE_BYTES + 1)

    await expect(files.write("agent-1", "MEMORY.md", tooLong)).rejects.toThrow("too long")
  })

  it("deletes an agent's files when the agent is deleted", async () => {
    const { core, files } = setup()
    await files.write("agent-1", "SOUL.md", "# Researcher\n")

    core.db.delete(schema.agent).run()

    expect(core.db.select().from(schema.agentFile).all()).toEqual([])
  })

  it("only accepts the three file names", () => {
    expect(isAgentFileName("SOUL.md")).toBe(true)
    expect(isAgentFileName("MEMORY.md")).toBe(true)
    expect(isAgentFileName("../secrets.json")).toBe(false)
    expect(isAgentFileName("soul.md")).toBe(false)
  })
})
