/**
 * browser.*: each chat's own browser, driven by the agent's JavaScript.
 *
 *   browser.run   { session, code }   runs the code in the chat's REPL (browser/repl.ts)
 *                                     → { content: [text…, images…], error? }
 *   browser.view  { session }         the live view: the chat's tabs whenever they change,
 *                                     a frame (JPEG) of its current tab whenever the page
 *                                     changes, and a still of each other tab, until cancelled
 *                                     and where the agent's pointer is about to act (pointer)
 *   browser.closeTab { session, tab } the person closing a tab from the live view
 *   browser.takeOver { session, url }  you taking it over, on url's site (browser/sessions.ts)
 *   browser.input  { session, events } what you do on it, played on its current tab (browser/take-over.ts)
 *   browser.go     { session, url | back }  you type an address on it, or go back
 *   browser.save   { session }         you're done: its sign-ins kept now
 *
 * The sessions themselves (Chromium, tabs, the shared cookie jar) are
 * browser/sessions.ts.
 *
 * The live view is Chrome's own screencast (Playwright's page.screencast).
 * Several people watching one chat share one screencast; it stops when the
 * last one leaves. Every 250 ms it checks which tab the chat is on, so it
 * follows the agent to another tab, and sends the tab list when it changed.
 * The other tabs don't stream: each gets a still (one screenshot) when it
 * first shows up and whenever its address or title changes, so every tab
 * card has a picture without a screencast per tab.
 * On a slow line the newest frame of each tab wins: frames wait while the
 * line is backed up, and a newer one of the same tab replaces one still waiting.
 * A sleeping tab (browserheap) has no page to take a still of: its card keeps
 * the last one it had. When the current tab wakes up it has a new page, and
 * the screencast moves to it.
 *
 * Uses:    handler.ts, browser/sessions.ts, server-cookies.ts (CookieStore), playwright-core
 * Used by: handlers/index.ts (only on a computer with our browser)
 * Built:   5.6 · browser.view 5.7 · the REPL, tabs, the pointer, take-over 5.7
 */

import type { BrowserFrame, BrowserTab, BrowserTabsEvent, BrowserViewEvent } from "@app/protocol"
import type { BlockingOptions, Tab } from "browserheap"
import type { Page } from "playwright-core"
import type { ReadUpload } from "../browser/agent-page.ts"
import { watchPointer } from "../browser/pointer.ts"
import { BrowserSessions, currentTab, TAB_HEIGHT, TAB_WIDTH } from "../browser/sessions.ts"
import type { Handler, HandlerCall } from "../handler.ts"
import { HandlerError } from "../handler.ts"
import type { CookieStore } from "../server-cookies.ts"

/** How often a watched chat's tabs are checked, to follow it to another tab. */
const FOLLOW_MS = 250

/** JPEG quality of the live view's frames: small enough to stream, sharp enough to read. */
const FRAME_QUALITY = 60

/** JPEG quality of another tab's still: it's shown small, on its card. */
const STILL_QUALITY = 50

/** A still that takes longer than this (a page still loading) is tried again on a later check. */
const STILL_TIMEOUT_MS = 3_000

/** A frame waits while more than this is still unsent on the line (about two frames). */
const MAX_UNSENT_BYTES = 64 * 1024

/** How soon a waiting frame tries again. */
const SEND_RETRY_MS = 30

export interface BrowserHandlers {
  "browser.run": Handler<"browser.run">
  "browser.view": Handler<"browser.view">
  "browser.closeTab": Handler<"browser.closeTab">
  "browser.closeSession": Handler<"browser.closeSession">
  "browser.takeOver": Handler<"browser.takeOver">
  "browser.input": Handler<"browser.input">
  "browser.go": Handler<"browser.go">
  "browser.save": Handler<"browser.save">
}

export interface BrowserOptions {
  /** Where the cookie jar is kept (the server). */
  cookies: CookieStore
  /** How many of a chat's tabs are real pages at once (browser/sessions.ts). */
  maxLive?: number
  /** What to block (browser/sessions.ts). */
  block?: BlockingOptions | false
  /** The browser to start, on your own machine (browser/find-browser.ts). */
  executablePath?: string
  /** Reads the agent's files for uploads (browser/agent-page.ts). Unset: no uploads. */
  readUpload?: ReadUpload
}

/** One chat's browser being watched: one screencast, shared by everyone watching it. */
interface Watch {
  viewers: Set<(event: BrowserViewEvent) => void>
  /** The latest tab list and each tab's latest frame, for a viewer who joins while nothing is changing. */
  lastTabs: BrowserTabsEvent | null
  lastFrames: Map<string, BrowserFrame>
}

/** The browser's handlers, and how to close the browser when the computer stops. */
export function browserHandlers(options: BrowserOptions): {
  handlers: BrowserHandlers
  close(): Promise<void>
} {
  const sessions = new BrowserSessions(options)
  /** The chats someone is watching now, by session id. */
  const watches = new Map<string, Watch>()

  /**
   * Streams the chat's current tab to its viewers for as long as anyone is
   * watching, following it to another tab, and sends its tabs when they change.
   */
  async function castWhileWatched(sessionId: string, watch: Watch): Promise<void> {
    /** The page being streamed: the current tab's live page. */
    let casting: Page | null = null
    let tabsShown = ""
    /** What each other tab's still shows (its address and title), to take a new one when that changes. */
    const stillOf = new Map<string, string>()
    /** Stills being taken now: they run beside the loop, so a slow page never holds up following the agent. */
    let takingStills = false
    /** The tab whose pointer is heard (the current one), and how to stop hearing it. */
    let pointing: Tab | null = null
    let stopPointing = () => {}

    while (watches.get(sessionId) === watch) {
      const session = sessions.session(sessionId)
      const current = session === undefined ? null : currentTab(session)

      if (session !== undefined) {
        const tabs = await tabsOf(session.browser.tabs)
        const event: BrowserTabsEvent = {
          type: "tabs",
          tabs,
          current: current === null ? null : current.id,
        }
        const shown = JSON.stringify(event)
        if (shown !== tabsShown) {
          tabsShown = shown
          watch.lastTabs = event
          send(watch, event)
          forgetClosedTabs(watch, stillOf, tabs)
        }
        if (!takingStills) {
          takingStills = true
          void takeStills(session.browser.tabs, tabs, current, stillOf, watch).finally(() => {
            takingStills = false
          })
        }
      }

      if (current !== pointing) {
        stopPointing()
        pointing = current
        stopPointing =
          current === null
            ? () => {}
            : watchPointer(current, (note) => send(watch, { type: "pointer", tab: current.id, ...note }))
      }

      const currentPage = current?.livePage ?? null
      if (currentPage !== casting) {
        await stopCasting(casting)
        casting = currentPage
        if (casting !== null && current !== null) {
          await startCasting(current.id, casting, watch)
        }
      }
      await sleep(FOLLOW_MS)
    }
    stopPointing()
    await stopCasting(casting)
  }

  const handlers: BrowserHandlers = {
    "browser.run": async ({ session, code }, call) => {
      return sessions.run(session, code, call.signal)
    },

    "browser.view": async ({ session }, call) => {
      const viewer = newestEventSender(call)

      let watch = watches.get(session)
      if (watch === undefined) {
        watch = { viewers: new Set(), lastTabs: null, lastFrames: new Map() }
        watches.set(session, watch)
        void castWhileWatched(session, watch)
      }
      watch.viewers.add(viewer)
      // Someone joining while nothing is changing still sees it.
      if (watch.lastTabs !== null) viewer(watch.lastTabs)
      for (const frame of watch.lastFrames.values()) viewer(frame)

      await untilAborted(call.signal)
      watch.viewers.delete(viewer)
      if (watch.viewers.size === 0) {
        watches.delete(session)
      }
      throw new HandlerError("Stopped watching.", "cancelled")
    },

    "browser.closeTab": async ({ session, tab }) => {
      await sessions.closeTab(session, tab)
      return {}
    },

    "browser.closeSession": async ({ session }) => {
      await sessions.closeSession(session)
      return {}
    },

    "browser.takeOver": async ({ session, url }) => {
      await sessions.takeOver(session, url)
      return {}
    },

    "browser.input": async ({ session, events }) => {
      await sessions.input(session, events)
      return {}
    },

    "browser.go": async ({ session, url, back }) => {
      await sessions.go(session, { url, back })
      return {}
    },

    "browser.save": async ({ session }) => {
      await sessions.save(session)
      return {}
    },
  }
  return {
    handlers,
    close: async () => {
      watches.clear()
      await sessions.close()
    },
  }
}

function send(watch: Watch, event: BrowserViewEvent): void {
  if (event.type === "frame") {
    watch.lastFrames.set(event.tab, event)
  }
  for (const viewer of watch.viewers) {
    viewer(event)
  }
}

/** Drops what we kept of tabs that have closed. */
function forgetClosedTabs(watch: Watch, stillOf: Map<string, string>, open: BrowserTab[]): void {
  const ids = new Set(open.map((tab) => tab.id))
  for (const id of watch.lastFrames.keys()) {
    if (!ids.has(id)) watch.lastFrames.delete(id)
  }
  for (const id of stillOf.keys()) {
    if (!ids.has(id)) stillOf.delete(id)
  }
}

/**
 * A still of each tab that isn't the current one, when it has none yet or
 * its address or title changed since. The current tab streams instead. All
 * at once, each with a time limit: twenty tabs opened together are twenty
 * pages loading, and one slow one mustn't keep the rest waiting.
 */
async function takeStills(
  open: readonly Tab[],
  tabs: BrowserTab[],
  current: Tab | null,
  stillOf: Map<string, string>,
  watch: Watch,
): Promise<void> {
  const shots: Promise<void>[] = []
  for (let index = 0; index < open.length; index++) {
    const each = open[index]
    const tab = tabs[index]
    if (each === undefined || tab === undefined || each === current) {
      continue
    }
    // Asleep: no page to take a picture of, and waking it just for a still would undo the sleep.
    const page = each.livePage
    if (page === null) {
      continue
    }
    const showing = `${tab.url} ${tab.title}`
    if (stillOf.get(tab.id) === showing) {
      continue
    }
    shots.push(takeStill(page, tab, showing, stillOf, watch))
  }
  await Promise.all(shots)
}

async function takeStill(
  page: Page,
  tab: BrowserTab,
  showing: string,
  stillOf: Map<string, string>,
  watch: Watch,
) {
  try {
    const jpeg = await page.screenshot({ type: "jpeg", quality: STILL_QUALITY, timeout: STILL_TIMEOUT_MS })
    stillOf.set(tab.id, showing)
    send(watch, {
      type: "frame",
      tab: tab.id,
      jpeg: jpeg.toString("base64"),
      url: tab.url,
      width: TAB_WIDTH,
      height: TAB_HEIGHT,
    })
  } catch {
    // Closed, or still loading past the time limit: the next check tries again.
  }
}

/** Each tab's id, address and title. A sleeping tab answers with what it had when it went to sleep. */
async function tabsOf(open: readonly Tab[]): Promise<BrowserTab[]> {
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

/** Chrome's screencast of one tab: a JPEG each time the page changes, to every viewer. */
async function startCasting(tabId: string, page: Page, watch: Watch): Promise<void> {
  try {
    await page.screencast.start({
      size: { width: TAB_WIDTH, height: TAB_HEIGHT },
      quality: FRAME_QUALITY,
      onFrame: (frame) => {
        const event: BrowserFrame = {
          type: "frame",
          tab: tabId,
          jpeg: frame.data.toString("base64"),
          url: page.url(),
          width: frame.viewportWidth,
          height: frame.viewportHeight,
        }
        send(watch, event)
      },
    })
  } catch {
    // The tab closed meanwhile: the next check finds the chat's new one.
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
 * Sends a viewer events as the line has room for them. Tab lists always go;
 * of each tab's frames, the newest wins: while the line is backed up a frame
 * waits, and a newer one of the same tab replaces it, so the viewer never
 * falls behind.
 */
function newestEventSender(call: HandlerCall): (event: BrowserViewEvent) => void {
  /** Frames waiting for room on the line, one per tab. */
  const waiting = new Map<string, BrowserFrame>()
  let retry: ReturnType<typeof setTimeout> | null = null

  function trySend() {
    retry = null
    while (waiting.size > 0 && !call.signal.aborted) {
      if (call.unsentBytes() > MAX_UNSENT_BYTES) {
        retry = setTimeout(trySend, SEND_RETRY_MS)
        return
      }
      const [tab, frame] = waiting.entries().next().value as [string, BrowserFrame]
      waiting.delete(tab)
      call.chunk(JSON.stringify(frame))
    }
  }

  return (event) => {
    // Tab lists and the pointer go at once: they're small, and the pointer should arrive before what it does.
    if (event.type !== "frame") {
      if (!call.signal.aborted) call.chunk(JSON.stringify(event))
      return
    }
    // A newer frame of this tab replaces the waiting one, and goes to the back.
    waiting.delete(event.tab)
    waiting.set(event.tab, event)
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
