import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { AgentHomes, MAX_AGENT_FILE_BYTES } from "../src/agents/home.ts"

const starterFiles = {
  "SOUL.md": "# Researcher\n",
  "USER.md": "# About you\n",
  "MEMORY.md": "# Memory\n",
}

function createHomes() {
  const dataDir = mkdtempSync(join(tmpdir(), "agent-home-test-"))
  return { dataDir, homes: new AgentHomes(dataDir) }
}

describe("agent homes", () => {
  it("creates the folder with its files under users/<userId>/agents/<agentId>", async () => {
    const { dataDir, homes } = createHomes()

    await homes.create("alice", "agent-1", starterFiles)

    const folder = join(dataDir, "users", "alice", "agents", "agent-1")
    expect(readFileSync(join(folder, "SOUL.md"), "utf8")).toBe("# Researcher\n")
    expect(readFileSync(join(folder, "USER.md"), "utf8")).toBe("# About you\n")
    expect(readFileSync(join(folder, "MEMORY.md"), "utf8")).toBe("# Memory\n")
    expect(existsSync(join(folder, "skills"))).toBe(true)
  })

  it("refuses to create a folder that already exists", async () => {
    const { homes } = createHomes()
    await homes.create("alice", "agent-1", starterFiles)

    await expect(homes.create("alice", "agent-1", starterFiles)).rejects.toThrow()
  })

  it("reads and writes a file", async () => {
    const { homes } = createHomes()
    await homes.create("alice", "agent-1", starterFiles)

    await homes.writeFile("alice", "agent-1", "MEMORY.md", "Alice prefers short answers.\n")

    expect(await homes.readFile("alice", "agent-1", "MEMORY.md")).toBe("Alice prefers short answers.\n")
  })

  it("refuses files that are too long", async () => {
    const { homes } = createHomes()
    await homes.create("alice", "agent-1", starterFiles)
    const tooLong = "x".repeat(MAX_AGENT_FILE_BYTES + 1)

    await expect(homes.writeFile("alice", "agent-1", "MEMORY.md", tooLong)).rejects.toThrow("too long")
  })

  it("refuses ids and file names that could escape the folder", async () => {
    const { homes } = createHomes()

    expect(() => homes.folderFor("alice", "../bob")).toThrow("Invalid id")
    expect(() => homes.folderFor("../../etc", "agent-1")).toThrow("Invalid id")
    // @ts-expect-error: a file name from a URL could be anything at runtime
    await expect(homes.readFile("alice", "agent-1", "../../secrets.json")).rejects.toThrow("Unknown file")
  })

  it("says not found for an agent that doesn't exist", async () => {
    const { homes } = createHomes()

    await expect(homes.readFile("alice", "nope", "SOUL.md")).rejects.toThrow("not found")
  })

  it("removes the whole folder", async () => {
    const { dataDir, homes } = createHomes()
    await homes.create("alice", "agent-1", starterFiles)

    await homes.remove("alice", "agent-1")

    expect(existsSync(join(dataDir, "users", "alice", "agents", "agent-1"))).toBe(false)
  })
})
