/**
 * browser.*: a browser of its own for each agent, with the sign-ins shared.
 *
 *   browser.open    { agent }            makes sure the agent's browser is open, with a tab
 *   browser.act     { agent, action }    navigate, back, forward, click, move, drag, scroll, type, key,
 *                                        new_tab, switch_tab, close_tab
 *   browser.capture { agent }            → a PNG of the agent's current tab, and its tabs
 *   browser.view    { agent }            the live view: the agent's current tab, a frame (JPEG) per
 *                                        change, until cancelled (5.7)
 *
 * One Chromium runs on the computer. Each agent gets its own browser context
 * in it: its own tabs, pages and mouse, so agents browse at the same time
 * without getting in each other's way (like Hark). What they share is the
 * cookie jar:
 *
 *   a new agent's browser       starts with every cookie in the jar: already signed in
 *   after each action           the cookies that changed in that agent's browser go into the jar
 *                               and into every other agent's browser, and the jar goes to the server
 *   an agent signs out          the cookie is gone from the jar and from every browser
 *
 * The jar is kept on the server, encrypted (cookies are sign-ins). Here it's
 * only in memory: in this program, which runs as root, while the agent's
 * commands run as `agent` (run-as.ts), so they can't read it.
 *
 * Chromium runs in its new headless mode: the full browser, without a
 * window, with an ordinary user agent.
 *
 * The live view is Chrome's own screencast (Playwright's page.screencast):
 * a frame only when the page changes, so a still page costs nothing. On a
 * slow link the newest frame wins: frames wait while the line is backed up,
 * and a newer one replaces one still waiting, so the view never lags behind.
 * Several
 * people watching one agent share one screencast; it stops when the last
 * one leaves.
 *
 * Uses:    handler.ts, cookie-jar.ts, server-cookies.ts (CookieStore), playwright-core,
 *          Playwright's Chromium (in our image), async-mutex
 * Used by: handlers/index.ts (only on a computer with our browser)
 * Built:   5.6 · browser.view (live view) 5.7
 */
import type { BrowserAction, BrowserCookie, BrowserFrame, BrowserState } from "@app/protocol"
import { Mutex } from "async-mutex"
import { type Browser, type BrowserContext, type Cookie, chromium, type Page } from "playwright-core"
import { applyChanges, changesBetween, hasChanges, unexpired } from "../cookie-jar.ts"
import { type Handler, type HandlerCall, HandlerError } from "../handler.ts"
import type { CookieStore } from "../server-cookies.ts"

export const TAB_WIDTH = 1280
export const TAB_HEIGHT = 800

/** How long a page gets to load after navigate, back or forward. */
const NAVIGATION_TIMEOUT_MS = 30_000

/** An agent's browser that's had nothing to do this long is closed. Its cookies are already in the jar. */
export const BROWSER_IDLE_MS = 10 * 60_000

/** How often a watched agent's current tab is checked, to follow it to another tab. */
const FOLLOW_MS = 250

/** JPEG quality of the live view's frames: small enough to stream, sharp enough to read. */
const FRAME_QUALITY = 60

/** A frame waits while more than this is still unsent on the line (about two frames). */
const MAX_UNSENT_BYTES = 64 * 1024

/** How soon a waiting frame tries again. */
const SEND_RETRY_MS = 30

export interface BrowserHandlers {
  "browser.open": Handler<"browser.open">
  "browser.capture": Handler<"browser.capture">
  "browser.act": Handler<"browser.act">
  "browser.view": Handler<"browser.view">
}

export interface BrowserOptions {
  /** Where the cookie jar is kept (the server). */
  cookies: CookieStore
}

/** One agent's browser. */
interface AgentBrowser {
  context: BrowserContext
  /** Its tabs, in the order they were opened. */
  tabs: Page[]
  /** The tab it's on. */
  current: Page | null
  /** Its cookies when we last looked, to see what changed since. */
  seen: BrowserCookie[]
  lastUsedAt: number
}

/** One agent's browser being watched: one screencast, shared by everyone watching it. */
interface Watch {
  viewers: Set<(frame: BrowserFrame) => void>
  /** The latest frame, for a viewer who joins while the page is still. */
  last: BrowserFrame | null
}

export function browserHandlers(options: BrowserOptions): BrowserHandlers {
  /** Chromium, while it's running. */
  let browser: Browser | null = null
  /** Starting it now, so two requests at once start one browser. */
  let starting: Promise<Browser> | null = null
  /** Every agent's cookies together. Loaded from the server when the browser first starts. */
  let jar: BrowserCookie[] = []
  /** Each agent's browser, by agent id. */
  const agents = new Map<string, AgentBrowser>()
  /** Cookies move between browsers one sync at a time, so no change is missed. */
  const cookieLock = new Mutex()
  /** The agents someone is watching now, by agent id. */
  const watches = new Map<string, Watch>()

  async function browserNow(): Promise<Browser> {
    if (browser !== null) {
      return browser
    }
    if (starting === null) {
      starting = startBrowser()
    }
    try {
      browser = await starting
    } finally {
      starting = null
    }
    // If it crashes, the next request starts it again (and the agents' browsers with it).
    browser.on("disconnected", () => {
      browser = null
      agents.clear()
    })
    return browser
  }

  async function startBrowser(): Promise<Browser> {
    jar = unexpired(await options.cookies.load())
    return chromium.launch({
      // The full Chromium, in its new headless mode.
      channel: "chromium",
      headless: true,
      args: [
        // Chromium's own sandbox can't start as root in a container; the
        // computer is the sandbox (a VM per user).
        "--no-sandbox",
        "--disable-dev-shm-usage",
      ],
    })
  }

  /** The agent's browser, opened (signed in, with a tab) if it doesn't have one. */
  async function browserFor(agent: string): Promise<AgentBrowser> {
    const chromiumNow = await browserNow()

    let mine = agents.get(agent)
    if (mine === undefined) {
      const context = await chromiumNow.newContext({
        viewport: { width: TAB_WIDTH, height: TAB_HEIGHT },
        userAgent: userAgentFor(chromiumNow.version()),
      })
      const opened: AgentBrowser = { context, tabs: [], current: null, seen: [], lastUsedAt: Date.now() }
      // A tab opened any way (by us, or by a link to a new tab) joins its tabs and becomes the current one.
      context.on("page", (page) => keepTab(opened, page))

      // Signed in with everything in the jar, without a sync slipping in between.
      await cookieLock.runExclusive(async () => {
        if (jar.length > 0) {
          await context.addCookies(jar)
        }
        opened.seen = jar
      })
      agents.set(agent, opened)
      mine = opened
    }

    if (mine.current === null) {
      mine.current = await mine.context.newPage()
    }
    mine.lastUsedAt = Date.now()
    return mine
  }

  /** What changed in this agent's cookies goes into the jar, every other agent's browser, and the server. */
  async function shareCookies(mine: AgentBrowser): Promise<void> {
    await cookieLock.runExclusive(async () => {
      const now = unexpired(toBrowserCookies(await mine.context.cookies()))
      const changes = changesBetween(mine.seen, now)
      mine.seen = now
      if (!hasChanges(changes)) {
        return
      }

      jar = applyChanges(jar, changes)
      for (const other of agents.values()) {
        if (other === mine) {
          continue
        }
        try {
          if (changes.set.length > 0) {
            await other.context.addCookies(changes.set)
          }
          for (const cookie of changes.removed) {
            await other.context.clearCookies({ name: cookie.name, domain: cookie.domain, path: cookie.path })
          }
          other.seen = applyChanges(other.seen, changes)
        } catch {
          // That browser closed meanwhile: it'll start from the jar next time.
        }
      }
      options.cookies.save(jar)
    })
  }

  // Close agents' browsers nobody's used in a while.
  const idleTimer = setInterval(() => {
    void closeIdle()
  }, 60_000)
  idleTimer.unref()

  async function closeIdle(): Promise<void> {
    const now = Date.now()
    for (const [agent, mine] of agents) {
      if (now - mine.lastUsedAt < BROWSER_IDLE_MS) {
        continue
      }
      agents.delete(agent)
      try {
        await shareCookies(mine)
        await mine.context.close()
      } catch {
        // Already closed.
      }
    }
  }

  return {
    "browser.open": async ({ agent }) => {
      return stateOf(await browserFor(agent))
    },

    "browser.capture": async ({ agent }) => {
      const mine = await browserFor(agent)
      // Pages set cookies as they load: catch those too.
      await shareCookies(mine)
      const png = await currentTab(mine).screenshot({ type: "png" })
      return { ...(await stateOf(mine)), png: png.toString("base64") }
    },

    "browser.act": async ({ agent, action }) => {
      const mine = await browserFor(agent)
      await perform(mine, action)
      await shareCookies(mine)
      return stateOf(mine)
    },

    "browser.view": async ({ agent }, call) => {
      const viewer = newestFrameSender(call)

      let watch = watches.get(agent)
      if (watch === undefined) {
        watch = { viewers: new Set(), last: null }
        watches.set(agent, watch)
        void castWhileWatched(agent, watch)
      }
      watch.viewers.add(viewer)
      // Someone joining a page that isn't changing still sees it.
      if (watch.last !== null) {
        viewer(watch.last)
      }

      await untilAborted(call.signal)
      watch.viewers.delete(viewer)
      if (watch.viewers.size === 0) {
        watches.delete(agent)
      }
      throw new HandlerError("Stopped watching.", "cancelled")
    },
  }

  /**
   * Streams the agent's current tab to its viewers for as long as anyone is
   * watching. Checks every FOLLOW_MS which tab that is, so it follows the
   * agent to a new tab, and waits while the agent has no browser.
   */
  async function castWhileWatched(agent: string, watch: Watch): Promise<void> {
    let casting: Page | null = null
    while (watches.get(agent) === watch) {
      const current = agents.get(agent)?.current ?? null
      if (current !== casting) {
        await stopCasting(casting)
        casting = current
        if (casting !== null) {
          await startCasting(casting, watch)
        }
      }
      await sleep(FOLLOW_MS)
    }
    await stopCasting(casting)
  }
}

/** Chrome's screencast of one tab: a JPEG each time the page changes, to every viewer. */
async function startCasting(page: Page, watch: Watch): Promise<void> {
  try {
    await page.screencast.start({
      size: { width: TAB_WIDTH, height: TAB_HEIGHT },
      quality: FRAME_QUALITY,
      onFrame: (frame) => {
        const sent: BrowserFrame = {
          jpeg: frame.data.toString("base64"),
          url: page.url(),
          width: frame.viewportWidth,
          height: frame.viewportHeight,
        }
        watch.last = sent
        for (const viewer of watch.viewers) {
          viewer(sent)
        }
      },
    })
  } catch {
    // The tab closed meanwhile: the next check finds the agent's new one.
  }
}

async function stopCasting(page: Page | null): Promise<void> {
  if (page === null) {
    return
  }
  try {
    await page.screencast.stop()
  } catch {
    // Already closed.
  }
}

/**
 * Sends a viewer the newest frame whenever the line has room for it. While
 * the line is backed up (a slow link), a frame waits, and a newer one
 * replaces it: the viewer sees fewer frames, but never an old one.
 */
function newestFrameSender(call: HandlerCall): (frame: BrowserFrame) => void {
  let waiting: BrowserFrame | null = null
  let retry: ReturnType<typeof setTimeout> | null = null

  function trySend() {
    retry = null
    if (waiting === null || call.signal.aborted) {
      return
    }
    if (call.unsentBytes() > MAX_UNSENT_BYTES) {
      retry = setTimeout(trySend, SEND_RETRY_MS)
      return
    }
    call.chunk(JSON.stringify(waiting))
    waiting = null
  }

  return (frame) => {
    waiting = frame
    if (retry === null) {
      trySend()
    }
  }
}

function untilAborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    signal.addEventListener("abort", () => resolve(), { once: true })
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Adds a tab to an agent's browser and makes it the current one; forgets it when it closes. */
function keepTab(mine: AgentBrowser, page: Page): void {
  mine.tabs.push(page)
  mine.current = page
  page.on("close", () => {
    mine.tabs = mine.tabs.filter((tab) => tab !== page)
    if (mine.current === page) {
      mine.current = mine.tabs.at(-1) ?? null
    }
  })
}

function currentTab(mine: AgentBrowser): Page {
  if (mine.current === null) {
    throw new HandlerError("This browser has no tab open. Open one with new_tab.")
  }
  return mine.current
}

/** Does one action in an agent's browser. */
async function perform(mine: AgentBrowser, action: BrowserAction): Promise<void> {
  if (action.type === "new_tab") {
    const page = await mine.context.newPage()
    mine.current = page
    if (action.url !== undefined && action.url !== "") {
      await navigation(() => page.goto(addressOf(action.url ?? ""), loading()))
    }
    return
  }
  if (action.type === "switch_tab") {
    mine.current = tabNumbered(mine, action.tab)
    return
  }
  if (action.type === "close_tab") {
    const page = action.tab === undefined ? currentTab(mine) : tabNumbered(mine, action.tab)
    await page.close()
    // Never leave an agent with no tab at all.
    if (mine.tabs.length === 0) {
      mine.current = await mine.context.newPage()
    }
    return
  }

  const page = currentTab(mine)
  if (action.type === "navigate") {
    await navigation(() => page.goto(addressOf(action.url), loading()))
  } else if (action.type === "back") {
    await navigation(() => page.goBack(loading()))
  } else if (action.type === "forward") {
    await navigation(() => page.goForward(loading()))
  } else if (action.type === "click") {
    await page.mouse.click(action.x, action.y, {
      button: action.button ?? "left",
      clickCount: action.count ?? 1,
    })
  } else if (action.type === "move") {
    await page.mouse.move(action.x, action.y)
  } else if (action.type === "drag") {
    await page.mouse.move(action.from.x, action.from.y)
    await page.mouse.down()
    await page.mouse.move(action.to.x, action.to.y, { steps: 10 })
    await page.mouse.up()
  } else if (action.type === "scroll") {
    await page.mouse.move(action.x, action.y)
    // One wheel click is about 100 pixels.
    await page.mouse.wheel(action.dx * 100, action.dy * 100)
  } else if (action.type === "type") {
    await page.keyboard.type(action.text, { delay: 12 })
  } else {
    await page.keyboard.press(keysFor(action.keys))
  }
}

/** Tab number `n` (from 1), or an error that says which numbers there are. */
function tabNumbered(mine: AgentBrowser, n: number): Page {
  const page = mine.tabs[n - 1]
  if (page === undefined) {
    throw new HandlerError(`There's no tab ${n}: you have tabs 1 to ${mine.tabs.length}.`, "not_found")
  }
  return page
}

function loading() {
  return { waitUntil: "domcontentloaded" as const, timeout: NAVIGATION_TIMEOUT_MS }
}

/** A navigation, with its failure ("couldn't reach the site") in words the agent can act on. */
async function navigation(go: () => Promise<unknown>): Promise<void> {
  try {
    await go()
  } catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error)
    throw new HandlerError(`Couldn't load the page: ${message}`)
  }
}

/** The agent's tabs and which one it's on. */
async function stateOf(mine: AgentBrowser): Promise<BrowserState> {
  const tabs: BrowserState["tabs"] = []
  for (const page of mine.tabs) {
    let title = ""
    try {
      title = await page.title()
    } catch {
      // Mid-navigation: no title yet.
    }
    tabs.push({ url: page.url(), title })
  }
  const current = mine.current === null ? 0 : mine.tabs.indexOf(mine.current) + 1
  return { width: TAB_WIDTH, height: TAB_HEIGHT, tabs, current }
}

/** Playwright's cookies, as the protocol has them. */
function toBrowserCookies(cookies: Cookie[]): BrowserCookie[] {
  const result: BrowserCookie[] = []
  for (const cookie of cookies) {
    result.push({
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path,
      expires: cookie.expires,
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: cookie.sameSite,
    })
  }
  return result
}

/**
 * The user agent of an ordinary Chrome on Linux. Headless Chromium says
 * "HeadlessChrome", which some sites turn away. "141.0.7390.37" → "…Chrome/141.0.0.0…",
 * the way Chrome itself reports it.
 */
export function userAgentFor(version: string): string {
  const major = version.split(".")[0]
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
}

/** "example.com" → "https://example.com". Anything with a scheme stays as it is. */
export function addressOf(url: string): string {
  const trimmed = url.trim()
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return trimmed
  }
  return `https://${trimmed}`
}

/**
 * Key names as people write them, as Playwright knows them:
 * "ctrl+a" → "Control+a", "cmd+shift+t" → "Meta+Shift+t", "return" → "Enter".
 */
export function keysFor(keys: string): string {
  const names: Record<string, string> = {
    ctrl: "Control",
    control: "Control",
    cmd: "Meta",
    command: "Meta",
    meta: "Meta",
    super: "Meta",
    win: "Meta",
    alt: "Alt",
    option: "Alt",
    shift: "Shift",
    enter: "Enter",
    return: "Enter",
    esc: "Escape",
    escape: "Escape",
    tab: "Tab",
    space: "Space",
    backspace: "Backspace",
    delete: "Delete",
    up: "ArrowUp",
    down: "ArrowDown",
    left: "ArrowLeft",
    right: "ArrowRight",
    pageup: "PageUp",
    pagedown: "PageDown",
    home: "Home",
    end: "End",
  }
  const parts: string[] = []
  for (const part of keys.split("+")) {
    const name = part.trim()
    parts.push(names[name.toLowerCase()] ?? name)
  }
  return parts.join("+")
}
