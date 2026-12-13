/**
 * The browser on this computer: one Chromium, and a session for each chat
 * that uses it (Aside's sessions).
 *
 *   const browsers = new BrowserSessions({ cookies })
 *   await browsers.run("chat-1", `await openTab("example.com"); console.log((await snapshot(page)).tree)`, signal)
 *   browsers.session("chat-1")       its tabs, for the live view
 *   browsers.closeTab("chat-1", "t3")  the person closing a tab from the live view
 *   await browsers.closeSession("chat-1")  the chat's run was stopped, or its work is over
 *   await browsers.close()           the computer is stopping
 *
 * A session is an browserheap browser of its own (the npm package), in
 * the one Chromium: its own context and tabs, so chats browse at once without
 * getting in each other's way, and its own REPL (repl.ts), whose scope lasts
 * as long as the session. Only the tabs the chat used most recently are real
 * pages (`maxLive`); the others sleep, keeping where they were, and open again
 * when the agent uses them. Ads and trackers are blocked (`block`). What every
 * session shares is the cookie jar (the user's sign-ins):
 *
 *   a new session              starts with every cookie in the jar: already signed in
 *   after each REPL call       the cookies that changed in that session go into the jar,
 *                              into every other session, and to the server
 *   a sign-out                 the cookie is gone from the jar and from every session
 *
 * The jar is kept on the server, encrypted (server-cookies.ts); here only in
 * memory, in this program, which runs as root while the agent's shell and
 * files run as `agent`, so they can't read it. The REPL's sandbox can't reach
 * it either (agent-page.ts).
 *
 * A tab the page opens itself (a link to a new tab, a popup) joins the
 * session's tabs and becomes the current one, the way openTab() does
 * (browserheap adopts it and tells us).
 * A session nobody has used for 10 minutes is closed; its cookies are in the
 * jar already.
 *
 * The browser runs headless, with an ordinary user agent: the full Chromium on
 * a cloud computer, and on your own machine whichever is there (find-browser.ts).
 *
 * What a site's check or sign-in loads (Cloudflare's, Google's, hCaptcha's…)
 * is never blocked as an ad or tracker (isChallenge).
 *
 * Uses:    browserheap, playwright-core, browser/repl.ts, agent-page.ts, snapshot.ts, touches.ts,
 *          cookie-jar.ts, server-cookies.ts (CookieStore), async-mutex
 * Used by: handlers/browser.ts
 * Built:   5.6 · on browserheap (sleeping tabs, blocking)
 */

import type { BrowserCookie, BrowserInput, BrowserTab, BrowserTouch, FilmPiece } from "@app/protocol"
import { Mutex } from "async-mutex"
import { type AgentBrowser, type BlockingOptions, launch, type Tab } from "browserheap"
import { type Browser, type Cookie, chromium, type Page } from "playwright-core"
import { applyChanges, changesBetween, hasChanges, unexpired } from "../cookie-jar.ts"
import type { CookieStore } from "../server-cookies.ts"
import {
  ACTION_TIMEOUT_MS,
  AgentPage,
  NAVIGATION_TIMEOUT_MS,
  type ReadUpload,
  webAddress,
} from "./agent-page.ts"
import { watchNotices } from "./notices.ts"
import { Repl, type ReplResult } from "./repl.ts"
import { ensureWorld, registerRefSelector } from "./snapshot.ts"
import { Player } from "./take-over.ts"
import { recordTouches, TouchLog } from "./touches.ts"

export const TAB_WIDTH = 1280
export const TAB_HEIGHT = 800

/** A session nobody has used this long is closed. */
export const SESSION_IDLE_MS = 10 * 60_000

/** One chat's browser. */
export interface Session {
  id: string
  /** Its tabs (browser.tabs, in the order they were opened, live or asleep) and its context. */
  browser: AgentBrowser
  /** The tab it's on. */
  current: Tab | null

  /** The REPL's page objects, one per tab, so `page === tabs[0]` holds in the agent's code. */
  pages: WeakMap<Tab, AgentPage>
  repl: Repl
  /** What the code that's running touches, for the chat (touches.ts). */
  touches: TouchLog | null
  /** The tabs, and the one it was on, when it last touched something. */
  touchedTabs: { list: BrowserTab[]; on: string } | null
  /** The files of pages the chat has been sent, by fingerprint (page-shot.ts). */
  sentPieces: Set<string>
  /** This call has said which tabs there are. */
  toldTabs: boolean
  /** Its cookies when we last looked, to see what changed since. */
  seen: BrowserCookie[]
  lastUsedAt: number
  /** Plays what you do on it (take-over.ts), batch after batch, on your clock. */
  player: Player
}

export interface BrowserSessionsOptions {
  /** Where the cookie jar is kept (the server). */
  cookies: CookieStore
  /**
   * The browser to start (find-browser.ts), on your own machine: with Chromium's own sandbox around its
   * pages, since nothing else is. Unset: Playwright's Chromium, in a container that is the sandbox.
   */
  executablePath?: string
  /** How many of a chat's tabs are real pages at once; the rest sleep. Default 2. */
  maxLive?: number
  /** What to block. Default: ads and trackers, keeping pictures for screenshots. False: nothing. */
  block?: BlockingOptions | false
  /** Reads the agent's files for uploads (setInputFiles). Unset: the browser can't upload. */
  readUpload?: ReadUpload
}

/** Pictures stay: the agent looks at screenshots. */
const DEFAULT_BLOCK: BlockingOptions = { ads: true, media: false }

export class BrowserSessions {
  private options: BrowserSessionsOptions
  /** Chromium, while it's running. */
  private browser: Browser | null = null
  /** Starting it now, so two calls at once start one browser. */
  private starting: Promise<Browser> | null = null
  /** Every session's cookies together. Loaded from the server when Chromium first starts. */
  private jar: BrowserCookie[] = []
  private sessions = new Map<string, Session>()
  /** Opening a session now, by id, so two calls at once open one. */
  private opening = new Map<string, Promise<Session>>()
  /** Cookies move between sessions one sync at a time, so no change is missed. */
  private cookieLock = new Mutex()

  private idleTimer: ReturnType<typeof setInterval>

  constructor(options: BrowserSessionsOptions) {
    this.options = options
    this.idleTimer = setInterval(() => {
      void this.closeIdle()
    }, 60_000)
    this.idleTimer.unref()
  }

  /** Closes Chromium and every session: the computer is stopping. The jar is on the server already. */
  async close(): Promise<void> {
    clearInterval(this.idleTimer)
    const browser = this.browser ?? (await this.starting?.catch(() => null)) ?? null
    this.browser = null
    for (const session of this.sessions.values()) session.repl.dispose()
    this.sessions.clear()
    await browser?.close().catch(() => {})
  }

  /**
   * Runs REPL code in the chat's session, opening it first if needed, then shares its cookies. `onTouch` hears what
   * the code touches, as it does.
   */
  async run(
    sessionId: string,
    code: string,
    signal: AbortSignal,
    onTouch?: (touch: BrowserTouch | FilmPiece) => void,
    film = false,
  ): Promise<ReplResult> {
    const session = await this.open(sessionId)
    session.lastUsedAt = Date.now()
    session.toldTabs = false
    session.touches =
      onTouch === undefined
        ? null
        : new TouchLog(onTouch, (tab) => tabsChanged(session, tab), film ? session.sentPieces : null)
    try {
      return await session.repl.run(code, signal)
    } finally {
      session.touches = null
      session.lastUsedAt = Date.now()
      await this.shareCookies(session).catch(() => {})
    }
  }

  /** The chat's session, if it has one open. */
  session(sessionId: string): Session | undefined {
    return this.sessions.get(sessionId)
  }

  /** Closes one of the chat's tabs by its id. False when there's no such tab (closed already). */
  async closeTab(sessionId: string, tabId: string): Promise<boolean> {
    const session = this.sessions.get(sessionId)
    const tab = session?.browser.tabs.find((each) => each.id === tabId)
    if (tab === undefined) {
      return false
    }
    await tab.close()
    return true
  }

  /**
   * You take the chat's browser over: opened if it isn't, and on `url`'s site, in a new tab unless the
   * one it's on is there already (the page the agent left, mid-sign-in, stays as it is).
   */
  async takeOver(sessionId: string, url: string): Promise<void> {
    const session = await this.open(sessionId)
    session.lastUsedAt = Date.now()
    const on = currentTab(session)
    const there = on?.livePage?.url() ?? on?.url ?? ""
    if (on !== null && sameSite(there, url)) {
      await on.page()
      return
    }
    await this.openTab(session, url).catch(() => {
      // Slow to load: it's open, and you see it load.
    })
  }

  /**
   * Queues what you did on the chat's current tab, after what they did before (take-over.ts), and returns at
   * once: their next batch is on its way while this one plays.
   */
  async input(sessionId: string, events: readonly BrowserInput[]): Promise<void> {
    const session = this.sessions.get(sessionId)
    const tab = session === undefined ? null : currentTab(session)
    if (session === undefined || tab === null) {
      throw new Error("This chat's browser isn't open.")
    }
    session.lastUsedAt = Date.now()
    session.player
      .play(() => tab.page(), events)
      .catch((error) => console.error("Browser: playing your input failed", error))
  }

  /** You going somewhere on the chat's current tab: an address (http or https only), or back. */
  async go(sessionId: string, to: { url?: string; back?: boolean }): Promise<void> {
    const session = this.sessions.get(sessionId)
    const tab = session === undefined ? null : currentTab(session)
    if (session === undefined || tab === null) {
      throw new Error("This chat's browser isn't open.")
    }
    session.lastUsedAt = Date.now()
    await session.player.idle()
    const page = await tab.page()
    if (to.back === true) {
      await page.goBack({ timeout: NAVIGATION_TIMEOUT_MS }).catch(() => null)
      return
    }
    const url = to.url ?? ""
    if (!/^https?:\/\//i.test(url)) {
      throw new Error("Only a web address (http or https).")
    }
    await page.goto(url, { timeout: NAVIGATION_TIMEOUT_MS }).catch(() => {
      // Slow to load: you see it load.
    })
  }

  /** Keeps what the chat's browser is signed in to now: into the jar, every other session, and the server. */
  async save(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (session !== undefined) {
      // What they typed last (an Enter on the sign-in form) lands before the sign-in is kept.
      await session.player.idle()
      await this.shareCookies(session)
    }
  }

  /** Closes the chat's whole session, keeping its cookies in the jar. Nothing when it has none open. */
  async closeSession(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (session === undefined) {
      return
    }
    this.sessions.delete(sessionId)
    session.repl.dispose()
    try {
      await this.shareCookies(session)
      await session.browser.close()
    } catch {
      // Already closed.
    }
  }

  /** The chat's session, opened (signed in, with its REPL) if it isn't. */
  private async open(sessionId: string): Promise<Session> {
    const existing = this.sessions.get(sessionId)
    if (existing !== undefined) {
      return existing
    }
    let opening = this.opening.get(sessionId)
    if (opening === undefined) {
      opening = this.create(sessionId)
      this.opening.set(sessionId, opening)
    }
    try {
      return await opening
    } finally {
      this.opening.delete(sessionId)
    }
  }

  private async create(sessionId: string): Promise<Session> {
    const chromiumNow = await this.chromium()
    // A tab the page opens itself becomes the current one; browserheap tells us about it.
    let session: Session | null = null
    const browser = await launch({
      engine: { kind: "browser", browser: chromiumNow },
      // The same browser every time, so a site sees one device coming back rather than a new one.
      context: {
        viewport: { width: TAB_WIDTH, height: TAB_HEIGHT },
        // Headless says so in its user agent, which some sites turn away.
        userAgent: userAgentFor(chromiumNow.version()),
        locale: "en-US",
      },
      maxLive: this.options.maxLive,
      block: this.options.block ?? DEFAULT_BLOCK,
      onNewTab: (tab) => {
        if (session !== null) {
          session.current = tab
        }
      },
    })
    browser.context.setDefaultTimeout(ACTION_TIMEOUT_MS)
    // A site's check or sign-in loads as it asks: past the blocker, which routed every request before this.
    if ((this.options.block ?? DEFAULT_BLOCK) !== false) {
      await browser.context.route(isChallenge, (route) => route.continue())
    }
    // Every page keeps the notices it shows for a moment (a toast, an alert), for the next snapshot.
    await browser.context.addInitScript(watchNotices)
    browser.context.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS)

    const opened: Session = {
      id: sessionId,
      browser,
      current: null,
      pages: new WeakMap(),
      repl: undefined as unknown as Repl,
      touches: null,
      touchedTabs: null,
      toldTabs: false,
      sentPieces: new Set(),
      seen: [],
      lastUsedAt: Date.now(),
      player: new Player(),
    }
    session = opened

    // Signed in with everything in the jar, without a sync slipping in between.
    await this.cookieLock.runExclusive(async () => {
      if (this.jar.length > 0) {
        await browser.context.addCookies(this.jar)
      }
      opened.seen = this.jar
    })

    opened.repl = await Repl.start({
      currentPage: () => {
        const tab = currentTab(opened)
        return tab === null ? null : this.pageOf(opened, tab)
      },
      tabs: () => opened.browser.tabs.map((tab) => this.pageOf(opened, tab)),
      openTab: (url) => this.openTab(opened, url),
      closeTab: (page) => AgentPage.tabOf(page).close(),
      annotatedScreenshot: async (page) => annotatedScreenshot(await AgentPage.unwrap(page)),
    })
    this.sessions.set(sessionId, opened)
    return opened
  }

  private pageOf(session: Session, tab: Tab): AgentPage {
    let page = session.pages.get(tab)
    if (page === undefined) {
      page = new AgentPage(tab, this.options.readUpload ?? null)
      session.pages.set(tab, page)
      recordTouches(tab, () => session.touches)
    }
    return page
  }

  private async openTab(session: Session, url: string): Promise<AgentPage> {
    // Checked before there's a tab, so a refused address doesn't leave an empty one.
    webAddress(url)
    const tab = await session.browser.open()
    session.current = tab
    const page = this.pageOf(session, tab)
    await page.goto(url)
    await ensureWorld((await tab.page()).mainFrame()).catch(() => {})
    return page
  }

  private async chromium(): Promise<Browser> {
    if (this.browser !== null) {
      return this.browser
    }
    this.starting ??= this.startChromium()
    try {
      this.browser = await this.starting
    } finally {
      this.starting = null
    }
    // If it crashes, the next call starts it again (and the sessions with it).
    this.browser.on("disconnected", () => {
      this.browser = null
      for (const session of this.sessions.values()) session.repl.dispose()
      this.sessions.clear()
    })
    return this.browser
  }

  private async startChromium(): Promise<Browser> {
    await registerRefSelector()
    this.jar = unexpired(await this.options.cookies.load())
    const { executablePath } = this.options
    if (executablePath !== undefined) {
      return chromium.launch({ executablePath, headless: true, chromiumSandbox: true })
    }
    return chromium.launch({
      // The full Chromium, in its new headless mode.
      channel: "chromium",
      headless: true,
      args: [
        // Chromium's own sandbox can't start as root in a container; the computer is the sandbox.
        "--no-sandbox",
        "--disable-dev-shm-usage",
      ],
    })
  }

  /**
   * What changed in this session's cookies goes into the jar, every other session, and the server.
   */
  private async shareCookies(session: Session): Promise<void> {
    await this.cookieLock.runExclusive(async () => {
      const now = unexpired(toBrowserCookies(await session.browser.context.cookies()))
      const changes = changesBetween(session.seen, now)
      session.seen = now
      if (!hasChanges(changes)) {
        return
      }

      this.jar = applyChanges(this.jar, changes)
      for (const other of this.sessions.values()) {
        if (other === session) {
          continue
        }
        try {
          if (changes.set.length > 0) {
            await other.browser.context.addCookies(changes.set)
          }
          for (const cookie of changes.removed) {
            await other.browser.context.clearCookies({
              name: cookie.name,
              domain: cookie.domain,
              path: cookie.path,
            })
          }
          other.seen = applyChanges(other.seen, changes)
        } catch {
          // That session closed meanwhile: it'll start from the jar next time.
        }
      }
      this.options.cookies.save(this.jar)
    })
  }

  private async closeIdle(): Promise<void> {
    const now = Date.now()
    for (const [id, session] of this.sessions) {
      if (now - session.lastUsedAt < SESSION_IDLE_MS) {
        continue
      }
      await this.closeSession(id)
    }
  }
}

/** The tab the chat is on: the one it chose, or, when that one closed, the last one opened. */
export function currentTab(session: Session): Tab | null {
  const current = session.current
  if (current !== null && !current.closed) {
    return current
  }
  session.current = session.browser.tabs.at(-1) ?? null
  return session.current
}

/**
 * What came of the tabs since the last touch, now there's one on `tab`; undefined when nothing did, but a call's first
 * touch says them anyway when there are several.
 */
async function tabsChanged(session: Session, tab: Tab): Promise<BrowserTouch["tabs"]> {
  const now = await tabsOf(session.browser.tabs)
  const before = session.touchedTabs
  session.touchedTabs = { list: now, on: tab.id }
  const told = session.toldTabs
  session.toldTabs = true
  const asBefore = !told && now.length > 1 ? { list: now, from: tab.id, to: tab.id } : undefined
  if (before === null) return asBefore
  const opened = now.filter(({ id }) => !before.list.some((old) => old.id === id))
  const closed = before.list.filter(({ id }) => !now.some((one) => one.id === id))
  if (opened.length === 0 && closed.length === 0 && before.on === tab.id) return asBefore
  return {
    list: [
      ...before.list.map(
        (old) => now.find(({ id }) => id === old.id) ?? { ...old, state: "closed" as const },
      ),
      ...opened.map((one) => ({ ...one, state: "opened" as const })),
    ],
    from: before.on,
    to: tab.id,
  }
}

/** The viewport, with each ref from the last snapshot drawn on its element. */
async function annotatedScreenshot(page: Page): Promise<Buffer> {
  await ensureWorld(page.mainFrame())
  await page.evaluate(() => (globalThis as unknown as { __o: { annotate(): number } }).__o.annotate())
  try {
    return await page.screenshot({ type: "png" })
  } finally {
    await page
      .evaluate(() => (globalThis as unknown as { __o: { unannotate(): void } }).__o.unannotate())
      .catch(() => {})
  }
}

/** Whether two addresses are on one site: "https://x.com/i/flow/login" and "https://x.com" are. */
export function sameSite(a: string, b: string): boolean {
  const host = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "")
    } catch {
      return null
    }
  }
  const one = host(a)
  return one !== null && one === host(b)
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

/** What sites' checks and sign-ins load, which are never blocked: a check that can't load can't pass. */
const CHALLENGE_HOSTS = [
  "challenges.cloudflare.com",
  "hcaptcha.com",
  "recaptcha.net",
  "accounts.google.com",
  "arkoselabs.com",
  "funcaptcha.com",
  "captcha-delivery.com",
]

/** reCAPTCHA on Google's own hosts: only its paths. */
const RECAPTCHA_HOSTS = new Set(["www.google.com", "google.com", "www.gstatic.com"])

export function isChallenge(url: URL): boolean {
  const host = url.hostname.toLowerCase()
  if (RECAPTCHA_HOSTS.has(host)) {
    return url.pathname.startsWith("/recaptcha/")
  }
  return CHALLENGE_HOSTS.some((one) => host === one || host.endsWith(`.${one}`))
}

/**
 * The user agent of an ordinary Chrome on this kind of machine. Headless Chromium says
 * "HeadlessChrome", which some sites turn away. "141.0.7390.37" → "…Chrome/141.0.0.0…".
 */
export function userAgentFor(version: string, platform: NodeJS.Platform = process.platform): string {
  const major = version.split(".")[0]
  const system = SYSTEMS[platform] ?? "X11; Linux x86_64"
  return `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
}

const SYSTEMS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "Macintosh; Intel Mac OS X 10_15_7",
  win32: "Windows NT 10.0; Win64; x64",
}

/** Each tab's id, address and title. A sleeping tab answers with what it had when it went to sleep. */
export async function tabsOf(open: readonly Tab[]): Promise<BrowserTab[]> {
  const tabs: BrowserTab[] = []
  for (const each of open) {
    let title = each.saved?.title ?? ""
    const page = each.livePage
    if (page !== null) {
      try {
        title = await page.title()
      } catch {
        // Mid-navigation: no title yet.
      }
    }
    tabs.push({ id: each.id, url: page?.url() ?? each.url, title })
  }
  return tabs
}
