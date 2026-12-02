/**
 * The memory tool: Anthropic's six commands on the core documents, with
 * mistakes coming back as errors the model reads.
 */
import { CoreDocsPart } from "@app/memory"
import { describe, expect, it } from "vitest"
import { createMemoryTool, type MemoryArgs } from "../src/tools/memory-tool.ts"
import type { ToolContext } from "../src/tools/tool.ts"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = await createTestCore()
  const agent = await core.agents.create("alice", { name: "Assistant" })
  const coreDocs = new CoreDocsPart(core.db)
  const tool = createMemoryTool(coreDocs)

  const context: ToolContext = {
    userId: "alice",
    agentId: agent.id,
    chatId: "chat-1",
    runId: "run-1",
    signal: new AbortController().signal,
    progress() {},
    show() {},
  }
  function call(args: MemoryArgs) {
    return tool.run(args, context)
  }
  const scope = { userId: "alice", agentId: agent.id }
  return { tool, call, coreDocs, scope, agentId: agent.id }
}

describe("the memory tool", () => {
  it("creates, edits and reads a document, as this agent in this run", async () => {
    const { call, coreDocs, scope, agentId } = await setup()
    const path = "/memories/USER.md"

    expect(await call({ command: "create", path, file_text: "## Preferences\n- Short answers." })).toEqual({
      text: "Created /memories/USER.md.",
    })
    await call({ command: "insert", path, insert_line: 2, insert_text: "- No emoji." })
    await call({ command: "str_replace", path, old_str: "Short", new_str: "Very short" })

    const read = await call({ command: "view", path })
    expect(read.text).toBe(
      "/memories/USER.md, lines 1 to 3 of 3:\n     1\t## Preferences\n     2\t- Very short answers.\n     3\t- No emoji.",
    )
    expect((await coreDocs.history(scope, path))[0]).toMatchObject({
      operation: "edit",
      agentId,
      runId: "run-1",
    })
  })

  it("views part of a document", async () => {
    const { call } = await setup()
    await call({ command: "create", path: "/memories/GOALS.md", file_text: "a\nb\nc\nd" })

    const read = await call({ command: "view", path: "/memories/GOALS.md", view_range: [2, -1] })
    expect(read.text).toBe("/memories/GOALS.md, lines 2 to 4 of 4:\n     2\tb\n     3\tc\n     4\td")
  })

  it("lists a folder", async () => {
    const { call } = await setup()
    expect((await call({ command: "view", path: "/memories" })).text).toBe("/memories is empty.")

    await call({ command: "create", path: "/memories/USER.md", file_text: "hi" })
    await call({ command: "create", path: "/memories/PEOPLE/Sam.md", file_text: "brother" })

    expect((await call({ command: "view", path: "/memories" })).text).toBe(
      "The documents in /memories:\n- /memories/PEOPLE/Sam.md (7 bytes)\n- /memories/USER.md (2 bytes)",
    )
    expect((await call({ command: "view", path: "/memories/PEOPLE" })).text).toBe(
      "The documents in /memories/PEOPLE:\n- /memories/PEOPLE/Sam.md (7 bytes)",
    )
  })

  it("deletes and renames", async () => {
    const { call, coreDocs, scope } = await setup()
    await call({ command: "create", path: "/memories/agent/notes.md", file_text: "x" })

    expect(
      (
        await call({
          command: "rename",
          old_path: "/memories/agent/notes.md",
          new_path: "/memories/NOTES.md",
        })
      ).text,
    ).toBe("Moved /memories/agent/notes.md to /memories/NOTES.md.")
    expect((await call({ command: "delete", path: "/memories/NOTES.md" })).text).toBe(
      "Deleted /memories/NOTES.md.",
    )
    expect(await coreDocs.list(scope)).toEqual([])
  })

  it("answers mistakes with errors the model can fix", async () => {
    const { call } = await setup()
    await call({ command: "create", path: "/memories/USER.md", file_text: "- yes\n- yes" })

    // Not there yet isn't a mistake: memory starts empty.
    expect(await call({ command: "view", path: "/memories/NOPE.md" })).toEqual({
      text: "/memories/NOPE.md doesn't exist yet. Use create to start it.",
    })
    expect(
      await call({ command: "str_replace", path: "/memories/NOPE.md", old_str: "a", new_str: "b" }),
    ).toEqual({
      text: "No document at /memories/NOPE.md",
      isError: true,
    })
    expect(
      await call({ command: "str_replace", path: "/memories/USER.md", old_str: "- yes", new_str: "x" }),
    ).toMatchObject({
      isError: true,
      text: expect.stringContaining("appears 2 times"),
    })
    expect(await call({ command: "create", path: "/memories/USER.md" })).toEqual({
      text: "This command needs file_text.",
      isError: true,
    })
    expect(await call({ command: "create", path: "/etc/passwd", file_text: "x" })).toMatchObject({
      isError: true,
    })
  })

  it("says what each call is doing, in words", async () => {
    const { tool } = await setup()
    const words = (args: MemoryArgs) => tool.activity?.(args)

    expect(words({ command: "str_replace", path: "/memories/USER.md" })).toEqual({
      activity: "Updating USER.md",
      activityDone: "Updated USER.md",
    })
    expect(words({ command: "create", path: "/memories/PEOPLE/Sam.md" })).toEqual({
      activity: "Saving PEOPLE/Sam.md",
      activityDone: "Saved PEOPLE/Sam.md",
    })
    expect(words({ command: "view", path: "/memories" })).toEqual({
      activity: "Looking through memory",
      activityDone: "Looked through memory",
    })
    expect(words({ command: "view", path: "/memories/GOALS.md" })?.activity).toBe("Reading GOALS.md")
  })
})
