/**
 * The browser tool: the agent's own browser on its cloud computer. It sees
 * the page and uses it the way a person does.
 *
 *   browser({ action: "navigate", url: "news.ycombinator.com" })   → goes there, then a screenshot
 *   browser({ action: "click", coordinate: [640, 120] })           → clicks, then a screenshot
 *   browser({ action: "type", text: "weather in Berlin" })         → types, then a screenshot
 *   browser({ action: "key", text: "Enter" })                      → presses it, then a screenshot
 *   browser({ action: "new_tab", url: "mail.google.com" })         → a second tab, then a screenshot
 *
 * Every action ends with a screenshot of the current tab and a list of the
 * agent's tabs, so the model always sees what its action did without asking.
 *
 * Each agent has its own browser (its own tabs), so agents browse at once,
 * and the sign-ins are shared: a sign-in in any agent's browser counts for
 * all of them (the computer's cookie jar, kept encrypted on the server). The
 * model never sees cookies: only the page.
 *
 * The page actions are the ones Anthropic's computer-use tool has (click,
 * double click, right click, move, drag, scroll, type, key, wait), which
 * current models know well, plus navigate, back, forward and the tab
 * actions, since the browser has no address bar or tab strip to click.
 *
 * Uses:    tools/cloud-computer.ts, tools/tool.ts, typebox
 * Used by: index.ts (when cloud computers are set up)
 * Built:   5.6
 */
import type { BrowserAction, BrowserState } from "@app/protocol"
import { Type } from "typebox"
import { type CloudComputer, computerErrorResult } from "./cloud-computer.ts"
import type { ToolActivityText, ToolContext, ToolDef, ToolResult } from "./tool.ts"

export type BrowserActionName =
  | "navigate"
  | "back"
  | "forward"
  | "screenshot"
  | "click"
  | "double_click"
  | "right_click"
  | "move"
  | "drag"
  | "scroll"
  | "type"
  | "key"
  | "wait"
  | "new_tab"
  | "switch_tab"
  | "close_tab"

export interface BrowserArgs {
  action: BrowserActionName
  /** navigate: where to go. */
  url?: string
  /** [x, y] in page pixels: where to click, move, scroll, or start a drag. */
  coordinate?: number[]
  /** drag: [x, y] where it ends. */
  to?: number[]
  /** type: the text. key: the keys, like "Enter" or "ctrl+a". */
  text?: string
  /** scroll: which way. */
  direction?: "up" | "down" | "left" | "right"
  /** scroll: how many wheel clicks. Default 3. */
  amount?: number
  /** wait: how many seconds. Default 2, at most 10. */
  seconds?: number
  /** switch_tab, close_tab: which tab, counting from 1. */
  tab?: number
}

/** How long the page gets to react to an action, before the screenshot. */
export const SETTLE_MS = 500

const DESCRIPTION = `Your own web browser on your cloud computer. Use it to work in websites the way a person does: read pages, click, fill in forms.

Sign-ins are shared with the person's other agents: if a site is signed in in any of their browsers, it's signed in in yours too, and if you sign out, they're signed out.

Every action ends with a screenshot of your current tab (1280×800) and a list of your tabs. Coordinates are pixels from the page's top-left corner: [x, y]. Look at the latest screenshot before you click, and click the middle of what you mean.

Actions: navigate (url); back; forward; screenshot; click, double_click, right_click (coordinate); move (coordinate); drag (coordinate to "to"); scroll (coordinate, direction, amount); type (text, into whatever has focus: click the field first); key (text, like "Enter", "Tab", "ctrl+a"); wait (seconds, for something to load); new_tab (url, optional); switch_tab (tab number); close_tab (tab number, or the current tab).

Never type passwords, one-time codes or card numbers yourself. When a site needs one, stop and ask the person to do that step.`

export function createBrowserTool(computer: CloudComputer): ToolDef<BrowserArgs> {
  return {
    name: "browser",
    description: DESCRIPTION,
    params: Type.Object({
      action: Type.Union(
        [
          Type.Literal("navigate"),
          Type.Literal("back"),
          Type.Literal("forward"),
          Type.Literal("screenshot"),
          Type.Literal("click"),
          Type.Literal("double_click"),
          Type.Literal("right_click"),
          Type.Literal("move"),
          Type.Literal("drag"),
          Type.Literal("scroll"),
          Type.Literal("type"),
          Type.Literal("key"),
          Type.Literal("wait"),
          Type.Literal("new_tab"),
          Type.Literal("switch_tab"),
          Type.Literal("close_tab"),
        ],
        { description: "What to do." },
      ),
      url: Type.Optional(
        Type.String({
          description: "navigate, new_tab: the address, like example.com or https://example.com/page.",
        }),
      ),
      coordinate: Type.Optional(
        Type.Array(Type.Integer({ minimum: 0 }), {
          minItems: 2,
          maxItems: 2,
          description:
            "[x, y] in pixels: for click, double_click, right_click, move, scroll, and where a drag starts.",
        }),
      ),
      to: Type.Optional(
        Type.Array(Type.Integer({ minimum: 0 }), {
          minItems: 2,
          maxItems: 2,
          description: "drag: [x, y] where it ends.",
        }),
      ),
      text: Type.Optional(
        Type.String({ description: 'type: the text. key: the keys, like "Enter" or "ctrl+a".' }),
      ),
      direction: Type.Optional(
        Type.Union([Type.Literal("up"), Type.Literal("down"), Type.Literal("left"), Type.Literal("right")], {
          description: "scroll: which way.",
        }),
      ),
      amount: Type.Optional(
        Type.Integer({ minimum: 1, maximum: 30, description: "scroll: how many wheel clicks. Default 3." }),
      ),
      seconds: Type.Optional(
        Type.Number({ minimum: 0, maximum: 10, description: "wait: how many seconds. Default 2." }),
      ),
      tab: Type.Optional(
        Type.Integer({
          minimum: 1,
          description: "switch_tab, close_tab: the tab's number, from your list of tabs.",
        }),
      ),
    }),
    risk: "outbound",

    activity(args) {
      return wordsFor(args)
    },

    async run(args, context) {
      let action: BrowserAction | null
      try {
        action = actionFor(args)
      } catch (error) {
        return { text: (error as Error).message, isError: true }
      }

      try {
        return await act(computer, context, args, action)
      } catch (error) {
        const failed = computerErrorResult(error)
        if (failed === null) {
          throw error
        }
        return failed
      }
    },
  }
}

/** Opens the agent's browser, does the action, lets the page settle, and takes a screenshot. */
async function act(
  computer: CloudComputer,
  context: ToolContext,
  args: BrowserArgs,
  action: BrowserAction | null,
): Promise<ToolResult> {
  // One browser per agent.
  const agent = context.agentId
  await computer.request(context, "browser.open", { agent })

  if (action !== null) {
    await computer.request(context, "browser.act", { agent, action })
  }
  if (args.action === "wait") {
    await sleep((args.seconds ?? 2) * 1000, context.signal)
  } else if (args.action !== "screenshot") {
    await sleep(SETTLE_MS, context.signal)
  }

  const shot = await computer.request(context, "browser.capture", { agent })
  return {
    text: `${doneText(args)}\n${tabsText(shot)}`,
    image: { data: shot.png, mimeType: "image/png" },
  }
}

/**
 * The model's arguments as one protocol action, or null for screenshot and
 * wait (which only look). Throws, with words the model can act on, when
 * something the action needs is missing.
 */
export function actionFor(args: BrowserArgs): BrowserAction | null {
  if (args.action === "screenshot" || args.action === "wait") {
    return null
  }
  if (args.action === "navigate") {
    return { type: "navigate", url: required(args.url, "navigate needs a url.") }
  }
  if (args.action === "back" || args.action === "forward") {
    return { type: args.action }
  }
  if (args.action === "new_tab") {
    if (args.url === undefined || args.url === "") {
      return { type: "new_tab" }
    }
    return { type: "new_tab", url: args.url }
  }
  if (args.action === "switch_tab") {
    if (args.tab === undefined) {
      throw new Error("switch_tab needs a tab number.")
    }
    return { type: "switch_tab", tab: args.tab }
  }
  if (args.action === "close_tab") {
    if (args.tab === undefined) {
      return { type: "close_tab" }
    }
    return { type: "close_tab", tab: args.tab }
  }
  if (args.action === "type") {
    return { type: "type", text: required(args.text, "type needs text.") }
  }
  if (args.action === "key") {
    return { type: "key", keys: required(args.text, 'key needs text, like "Enter" or "ctrl+a".') }
  }

  const [x, y] = pointOf(args.coordinate, `${args.action} needs a coordinate: [x, y].`)
  if (args.action === "click") {
    return { type: "click", x, y }
  }
  if (args.action === "double_click") {
    return { type: "click", x, y, count: 2 }
  }
  if (args.action === "right_click") {
    return { type: "click", x, y, button: "right" }
  }
  if (args.action === "move") {
    return { type: "move", x, y }
  }
  if (args.action === "drag") {
    const [toX, toY] = pointOf(args.to, 'drag needs "to": [x, y] where it ends.')
    return { type: "drag", from: { x, y }, to: { x: toX, y: toY } }
  }

  // scroll
  const amount = args.amount ?? 3
  const direction = args.direction ?? "down"
  let dx = 0
  let dy = 0
  if (direction === "down") {
    dy = amount
  } else if (direction === "up") {
    dy = -amount
  } else if (direction === "right") {
    dx = amount
  } else {
    dx = -amount
  }
  return { type: "scroll", x, y, dx, dy }
}

/** A call in words, by action. */
function wordsFor(args: BrowserArgs): ToolActivityText {
  if (args.action === "navigate") {
    const site = siteOf(args.url)
    return { activity: `Opening ${site}`, activityDone: `Opened ${site}` }
  }
  if (args.action === "back") {
    return { activity: "Going back", activityDone: "Went back" }
  }
  if (args.action === "forward") {
    return { activity: "Going forward", activityDone: "Went forward" }
  }
  if (args.action === "screenshot") {
    return { activity: "Looking at the page", activityDone: "Looked at the page" }
  }
  if (args.action === "type") {
    return { activity: "Typing", activityDone: "Typed" }
  }
  if (args.action === "key") {
    const keys = args.text ?? "a key"
    return { activity: `Pressing ${keys}`, activityDone: `Pressed ${keys}` }
  }
  if (args.action === "scroll") {
    return { activity: "Scrolling", activityDone: "Scrolled" }
  }
  if (args.action === "wait") {
    return { activity: "Waiting for the page", activityDone: "Waited for the page" }
  }
  if (args.action === "drag") {
    return { activity: "Dragging", activityDone: "Dragged" }
  }
  if (args.action === "move") {
    return { activity: "Moving the mouse", activityDone: "Moved the mouse" }
  }
  if (args.action === "new_tab") {
    if (args.url === undefined || args.url === "") {
      return { activity: "Opening a tab", activityDone: "Opened a tab" }
    }
    const site = siteOf(args.url)
    return { activity: `Opening ${site} in a new tab`, activityDone: `Opened ${site} in a new tab` }
  }
  if (args.action === "switch_tab") {
    return { activity: "Switching tabs", activityDone: "Switched tabs" }
  }
  if (args.action === "close_tab") {
    return { activity: "Closing a tab", activityDone: "Closed a tab" }
  }
  return { activity: "Clicking", activityDone: "Clicked" }
}

/** "https://www.example.com/a/b" → "example.com"; anything unreadable → "a page". */
function siteOf(url: string | undefined): string {
  if (url === undefined || url.trim() === "") {
    return "a page"
  }
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`
    return new URL(withScheme).hostname.replace(/^www\./, "")
  } catch {
    return "a page"
  }
}

/** What happened, for the model, before the screenshot. */
function doneText(args: BrowserArgs): string {
  const at = args.coordinate ? ` at (${args.coordinate[0]}, ${args.coordinate[1]})` : ""
  if (args.action === "screenshot") {
    return "Here's your tab."
  }
  if (args.action === "navigate") {
    return `Opened ${args.url}.`
  }
  if (args.action === "back" || args.action === "forward") {
    return `Went ${args.action}.`
  }
  if (args.action === "wait") {
    return `Waited ${args.seconds ?? 2} s.`
  }
  if (args.action === "type") {
    return "Typed it."
  }
  if (args.action === "key") {
    return `Pressed ${args.text}.`
  }
  if (args.action === "drag") {
    return `Dragged${at} to (${args.to?.[0]}, ${args.to?.[1]}).`
  }
  if (args.action === "new_tab") {
    return args.url ? `Opened ${args.url} in a new tab.` : "Opened a new tab."
  }
  if (args.action === "switch_tab") {
    return `Switched to tab ${args.tab}.`
  }
  if (args.action === "close_tab") {
    return args.tab === undefined ? "Closed the tab." : `Closed tab ${args.tab}.`
  }
  return `Did ${args.action.replace("_", " ")}${at}.`
}

/**
 * The agent's tabs, the current one marked:
 *
 *   Your tabs (the screenshot is tab 2):
 *     1. Example Domain — https://example.com/
 *   → 2. GitHub — https://github.com/
 */
function tabsText(state: BrowserState): string {
  const lines = [`Your tabs (the screenshot is tab ${state.current}):`]
  for (let i = 0; i < state.tabs.length; i++) {
    const tab = state.tabs[i]
    if (tab === undefined) {
      continue
    }
    const number = i + 1
    const marker = number === state.current ? "→ " : "  "
    const title = tab.title === "" ? "(no title)" : tab.title
    lines.push(`${marker}${number}. ${title} — ${tab.url}`)
  }
  return lines.join("\n")
}

function required(value: string | undefined, message: string): string {
  if (value === undefined || value === "") {
    throw new Error(message)
  }
  return value
}

function pointOf(point: number[] | undefined, message: string): [number, number] {
  const x = point?.[0]
  const y = point?.[1]
  if (x === undefined || y === undefined) {
    throw new Error(message)
  }
  return [x, y]
}

/** Waits, unless the turn is stopped first. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms)
    signal.addEventListener("abort", done)
    function done() {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
  })
}
