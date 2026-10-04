import { describe, expect, it } from "vitest"
import { starterFiles } from "../src/agents/templates.ts"

describe("agent templates", () => {
  it("writes the agent's name, job and user into its files", () => {
    const files = starterFiles({
      agentName: "Researcher",
      job: "Find and summarise papers.",
      userName: "Alice",
    })

    expect(files["SOUL.md"]).toContain("You are Researcher, one of Alice's agents.")
    expect(files["SOUL.md"]).toContain("Find and summarise papers.")
    expect(files["USER.md"]).toContain("# About Alice")
    expect(files["MEMORY.md"]).toContain("# Researcher's memory")
  })

  it("gives a general job when none is given", () => {
    const files = starterFiles({ agentName: "Helper", job: "  ", userName: "Alice" })

    expect(files["SOUL.md"]).toContain("Help Alice with whatever they ask.")
  })
})
