/** The browser tool, with a stand-in computer: the chat's session, what the model reads back, and its images. */
import type { ReplPart } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { createBrowserTool, MAX_IMAGES } from "../src/tools/browser-tool.ts"
import type { CloudComputer } from "../src/tools/cloud-computer.ts"
import type { ToolContext } from "../src/tools/tool.ts"

function setup(answer: { content: ReplPart[]; error?: string }) {
  const asked: { method: string; params: unknown }[] = []
  const computer = {
    async request(_context: ToolContext, method: string, params: unknown) {
      asked.push({ method, params })
      return answer
    },
  } as unknown as CloudComputer
  const context: ToolContext = {
    userId: "alice",
    agentId: "agent-7",
    chatId: "chat-1",
    runId: "r",
    signal: new AbortController().signal,
    progress: () => {},
  }
  const tool = createBrowserTool(computer)
  return { asked, tool, run: () => tool.run({ title: "Looking", code: "console.log(1)" }, context) }
}

const image: ReplPart = { type: "image", data: "aGk=", mimeType: "image/jpeg" }

describe("the browser tool", () => {
  it("runs the code in the chat's own browser, and gives back what it printed", async () => {
    const { asked, run } = setup({
      content: [
        { type: "text", text: "one" },
        { type: "text", text: "two" },
      ],
    })
    expect(await run()).toEqual({ text: "one\ntwo" })
    expect(asked).toEqual([{ method: "browser.run", params: { session: "chat-1", code: "console.log(1)" } }])
  })

  it("keeps what was printed before an error", async () => {
    const { run } = setup({ content: [{ type: "text", text: "before" }], error: "no element e9" })
    expect(await run()).toEqual({ text: "before\nError: no element e9", isError: true })
  })

  it("shows the model a few images, and says when there were more", async () => {
    const result = await setup({ content: Array(MAX_IMAGES + 2).fill(image) }).run()
    expect(result.images).toHaveLength(MAX_IMAGES)
    expect(result.text).toContain("2 more not shown")
  })

  it("says so when nothing was printed", async () => {
    expect((await setup({ content: [] }).run()).text).toContain("use console.log")
  })

  it("uses the model's title as the call's words", () => {
    const { tool } = setup({ content: [] })
    expect(tool.activity?.({ title: "Opening Hacker News", code: "" })).toEqual({
      activity: "Opening Hacker News",
      activityDone: "Opening Hacker News",
    })
  })

  it("only offers uploads where the agent has files", () => {
    const computer = {} as CloudComputer
    expect(createBrowserTool(computer, true).description).toContain("setInputFiles")
    expect(createBrowserTool(computer, false).description).not.toContain("setInputFiles")
  })
})
