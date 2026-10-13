/**
 * The browser tool, with a stand-in computer that records what it's asked:
 * every action opens the agent's own browser, acts, and ends with a
 * screenshot and the agent's tabs for the model.
 */
import { describe, expect, it } from "vitest"
import { actionFor, createBrowserTool } from "../src/tools/browser-tool.ts"
import type { CloudComputer } from "../src/tools/cloud-computer.ts"
import type { ToolContext } from "../src/tools/tool.ts"

const STATE = {
  width: 1280,
  height: 800,
  tabs: [
    { url: "https://example.com/", title: "Example Domain" },
    { url: "https://github.com/", title: "" },
  ],
  current: 1,
}

function setup() {
  const asked: { method: string; params: unknown }[] = []
  const computer = {
    async request(_context: ToolContext, method: string, params: unknown) {
      asked.push({ method, params })
      if (method === "browser.capture") {
        return { ...STATE, png: "iVBORw0KGgo=" }
      }
      return STATE
    },
  } as unknown as CloudComputer
  const context: ToolContext = {
    userId: "alice",
    agentId: "agent-7",
    chatId: "c",
    runId: "r",
    signal: new AbortController().signal,
    progress: () => {},
  }
  return { asked, tool: createBrowserTool(computer), context }
}

describe("the browser tool", () => {
  it("acts in the agent's own browser, then shows the model a screenshot and its tabs", async () => {
    const { asked, tool, context } = setup()
    const result = await tool.run({ action: "click", coordinate: [640, 120] }, context)

    expect(asked.map((call) => call.method)).toEqual(["browser.open", "browser.act", "browser.capture"])
    expect(asked[0]?.params).toEqual({ agent: "agent-7" })
    expect(asked[1]?.params).toEqual({ agent: "agent-7", action: { type: "click", x: 640, y: 120 } })
    expect(result).toEqual({
      text: [
        "Did click at (640, 120).",
        "Your tabs (the screenshot is tab 1):",
        "→ 1. Example Domain — https://example.com/",
        "  2. (no title) — https://github.com/",
      ].join("\n"),
      image: { data: "iVBORw0KGgo=", mimeType: "image/png" },
    })
  })

  it("navigates", async () => {
    const { asked, tool, context } = setup()
    await tool.run({ action: "navigate", url: "example.com" }, context)

    expect(asked[1]?.params).toEqual({ agent: "agent-7", action: { type: "navigate", url: "example.com" } })
  })

  it("only looks for a screenshot", async () => {
    const { asked, tool, context } = setup()
    await tool.run({ action: "screenshot" }, context)

    expect(asked.map((call) => call.method)).toEqual(["browser.open", "browser.capture"])
  })

  it("tells the model what an action is missing, and sends nothing", async () => {
    const { asked, tool, context } = setup()

    expect(await tool.run({ action: "click" }, context)).toEqual({
      text: "click needs a coordinate: [x, y].",
      isError: true,
    })
    expect(await tool.run({ action: "navigate" }, context)).toEqual({
      text: "navigate needs a url.",
      isError: true,
    })
    expect(asked).toEqual([])
  })

  it("turns the model's arguments into protocol actions", () => {
    expect(actionFor({ action: "double_click", coordinate: [1, 2] })).toEqual({
      type: "click",
      x: 1,
      y: 2,
      count: 2,
    })
    expect(actionFor({ action: "right_click", coordinate: [1, 2] })).toEqual({
      type: "click",
      x: 1,
      y: 2,
      button: "right",
    })
    expect(actionFor({ action: "scroll", coordinate: [5, 5], direction: "up", amount: 2 })).toEqual({
      type: "scroll",
      x: 5,
      y: 5,
      dx: 0,
      dy: -2,
    })
    expect(actionFor({ action: "drag", coordinate: [1, 1], to: [9, 9] })).toEqual({
      type: "drag",
      from: { x: 1, y: 1 },
      to: { x: 9, y: 9 },
    })
    expect(actionFor({ action: "back" })).toEqual({ type: "back" })
    expect(actionFor({ action: "key", text: "ctrl+a" })).toEqual({ type: "key", keys: "ctrl+a" })
    expect(actionFor({ action: "wait", seconds: 1 })).toBeNull()
  })

  it("has tab actions", () => {
    expect(actionFor({ action: "new_tab" })).toEqual({ type: "new_tab" })
    expect(actionFor({ action: "new_tab", url: "mail.google.com" })).toEqual({
      type: "new_tab",
      url: "mail.google.com",
    })
    expect(actionFor({ action: "switch_tab", tab: 2 })).toEqual({ type: "switch_tab", tab: 2 })
    expect(() => actionFor({ action: "switch_tab" })).toThrow("switch_tab needs a tab number.")
    expect(actionFor({ action: "close_tab" })).toEqual({ type: "close_tab" })
    expect(actionFor({ action: "close_tab", tab: 3 })).toEqual({ type: "close_tab", tab: 3 })
  })

  it("says what it's doing", () => {
    const { tool } = setup()
    expect(tool.activity?.({ action: "navigate", url: "https://www.github.com/login" })).toEqual({
      activity: "Opening github.com",
      activityDone: "Opened github.com",
    })
    expect(tool.activity?.({ action: "key", text: "Enter" })?.activity).toBe("Pressing Enter")
    expect(tool.activity?.({ action: "screenshot" })?.activity).toBe("Looking at the page")
    expect(tool.activity?.({ action: "new_tab", url: "mail.google.com" })?.activity).toBe(
      "Opening mail.google.com in a new tab",
    )
  })
})
