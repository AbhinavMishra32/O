/**
 * What the agent touches, with a picture of it: the very button it presses, the very field it fills in, cut out of
 * the page just before and just after. The chat shows them inside the step they belong to, and keeps them with it.
 *
 *   const log = new TouchLog((touch) => call.chunk(JSON.stringify(touch)))   one for each browser.run
 *   recordTouches(tab, () => session.touches)                                once for each tab
 *
 *   await noteRead(tab, page)                            → what the page says, line by line
 *   const touch = await startTouch(tab, page, { kind: "click", name: "Sign in", box })     → sent, with its picture
 *   await touch?.after(box)                                                                 → sent again, with both
 *
 * With each goes the page itself, to be drawn again (page-shot.ts): as it was, and what came of it.
 *
 * A picture never holds up or breaks the agent: it's taken in PICTURE_MS or left out, and an error is no picture.
 * A password field gets no picture after it's filled, and its text is dots (agent-page.ts).
 *
 * The element is drawn bigger than the page has it, so it's sharp on any screen, and the page around it as it is, straight from Chromium
 * (Page.captureScreenshot), which changes nothing on the page.
 *
 * Uses:    @app/protocol (BrowserTouch, FilmPiece), page-shot.ts, playwright-core, browserheap (Tab)
 * Used by: browser/agent-page.ts (takes them), browser/sessions.ts (one log for each call), handlers/browser.ts
 */
import type { BrowserTouch, FilmPiece, PageShot } from "@app/protocol"
import type { Tab } from "browserheap"
import type { CDPSession, Locator, Page } from "playwright-core"
import { pageShot } from "./page-shot.ts"

type Box = { x: number; y: number; width: number; height: number }

/** How long a picture may take. */
const PICTURE_MS = 600
/** And a page: it may have fonts to get. */
const PAGE_MS = 1_500
/** The page around the element, on every side. */
const MARGIN = 8
/** The biggest piece of page a picture shows. */
const MAX_WIDTH = 1280
const MAX_HEIGHT = 320
const SCALE = 2.5
/** The widest its picture gets, in its own pixels: a wide element is drawn less big. */
const SHARPEST = 1400
const QUALITY = 78
/** The whole window it's in, less sharp: the chat shows all of it, and only goes in for what's being used. */
const AROUND_SCALE = 1.3
const AROUND_QUALITY = 60

/** Scrolling to an element: the most windows pictured on the way (the first, then the last ones). */
const MAX_STOPS = 4

/** One call's touches, sent each time one starts or gets its second picture. */
export class TouchLog {
  private send: (touch: BrowserTouch | FilmPiece) => void
  private count = 0
  /** What came of the tabs since the last touch (sessions.ts). */
  readonly tabs: (tab: Tab) => Promise<BrowserTouch["tabs"]>
  /** The files of pages the chat has already, by fingerprint. Null: it doesn't want pages, only pictures. */
  readonly sent: Set<string> | null
  /** The page last read with nothing touched since: reading it again isn't news. */
  justRead: string | null = null

  constructor(
    send: (touch: BrowserTouch | FilmPiece) => void,
    tabs: (tab: Tab) => Promise<BrowserTouch["tabs"]> = async () => undefined,
    sent: Set<string> | null = null,
  ) {
    this.send = send
    this.tabs = tabs
    this.sent = sent
  }

  /** The next touch's number. */
  next(): number {
    this.count += 1
    return this.count
  }

  show(touch: BrowserTouch): void {
    this.send(touch)
  }

  /** The page as it stands, its new files sent ahead of it. */
  async shot(page: Page): Promise<PageShot | undefined> {
    if (this.sent === null) return undefined
    await picturesThere(page)
    try {
      const connection = await connectionOf(page)
      return await inTime(PAGE_MS, pageShot(page, connection, this.sent, this.send))
    } catch {
      return undefined
    }
  }
}

/** How long a page that has just opened may take to get the pictures in its window. */
const PICTURES_MS = 1_500
/** The address each page was last waited for at: once is enough. */
const waited = new WeakMap<Page, string>()

/** A page is there before its pictures are: it would be kept with holes in it. */
async function picturesThere(page: Page): Promise<void> {
  if (waited.get(page) === page.url()) return
  waited.set(page, page.url())
  await inTime(PICTURES_MS + 200, page.evaluate(untilPictures, PICTURES_MS)).catch(() => undefined)
}

/** Runs in the page: until the pictures in its window have come, or `most` ms have gone by. */
async function untilPictures(most: number): Promise<void> {
  const coming = Array.from(document.images).filter((picture) => {
    const { top, bottom, width } = picture.getBoundingClientRect()
    return !picture.complete && width > 0 && bottom > 0 && top < window.innerHeight
  })
  if (coming.length === 0) return
  await Promise.race([
    Promise.all(
      coming.map(
        (picture) =>
          new Promise((resolve) => {
            picture.addEventListener("load", resolve, { once: true })
            picture.addEventListener("error", resolve, { once: true })
          }),
      ),
    ),
    new Promise((resolve) => setTimeout(resolve, most)),
  ])
}

const logs = new WeakMap<Tab, () => TouchLog | null>()

/** Where the tab's touches go: the log of the call that's running, or nowhere. */
export function recordTouches(tab: Tab, log: () => TouchLog | null): void {
  logs.set(tab, log)
}

export function touchesRecorded(tab: Tab): boolean {
  return (logs.get(tab)?.() ?? null) !== null
}

export interface StartedTouch {
  /** The element as it is now it's been acted on. */
  after(box: Box | null): Promise<void>
  /** The page an address came to. */
  arrived(): Promise<void>
}

export async function startTouch(
  tab: Tab,
  page: Page,
  touch: Omit<
    BrowserTouch,
    "id" | "site" | "picture" | "around" | "scroll" | "tabs" | "after" | "shot" | "then"
  > & {
    box?: Box
  },
  way?: Way,
): Promise<StartedTouch | null> {
  const log = logs.get(tab)?.() ?? null
  if (log === null) return null
  const id = log.next()

  log.justRead = null
  const tabs = await log.tabs(tab).catch(() => undefined)
  const { box, ...about } = touch
  const address = page.url()
  const said = {
    id,
    ...about,
    ...(about.kind === "go" ? { fresh: address === "about:blank" } : {}),
    site: siteOf(address),
    ...(tabs === undefined ? {} : { tabs }),
    ...(box === undefined ? {} : { at: box }),
  }
  // First that it's happening: the pictures take a moment.
  if (box !== undefined) log.show(said)
  const area = box === undefined ? null : areaAround(box, page.viewportSize())
  const wide = area === null ? null : windowOf(page)
  // One after the other: Chromium lays the page out for each picture, and two at once get each other's.
  const picture = area === null ? undefined : await pictureOf(page, area)
  const around =
    wide === null || picture === undefined
      ? undefined
      : await pictureOf(page, wide, AROUND_SCALE, AROUND_QUALITY)
  const at = await placeOf(page)
  const scroll = wide === null || way === undefined ? [] : await wayTo(page, way, wide)
  // Going somewhere starts from nothing.
  const shot = about.kind === "go" ? undefined : await log.shot(page)
  const shown: BrowserTouch = {
    ...said,
    ...(shot === undefined ? {} : { shot }),
    ...(picture === undefined || area === null || box === undefined
      ? {}
      : {
          picture: { jpeg: picture, width: area.width, height: area.height },
          box: { x: box.x - area.x, y: box.y - area.y, width: box.width, height: box.height },
          ...(around === undefined || wide === null
            ? {}
            : {
                around: {
                  jpeg: around,
                  width: wide.width,
                  height: wide.height,
                  x: area.x - wide.x,
                  y: area.y - wide.y,
                  ...at,
                },
                // The page itself scrolls, when it's there.
                ...(scroll.length === 0 || shot !== undefined ? {} : { scroll }),
              }),
        }),
  }
  log.show(shown)

  /** The element as it is now, when it's still there and looks different. */
  async function afterPicture(now: Box | null): Promise<string | undefined> {
    if (area === null || box === undefined || shown.picture === undefined || now === null) return undefined
    // On another page now: something else that looks like it isn't it. Nor is one that's out of view.
    const view = page.viewportSize() ?? WINDOW
    if (page.url() !== address || now.y < 0 || now.y + now.height > view.height) return undefined
    // The same piece around it, wherever it is now, so the two pictures lie over each other.
    const there = { ...area, x: now.x - (box.x - area.x), y: now.y - (box.y - area.y) }
    const jpeg = await pictureOf(page, there)
    return jpeg === picture ? undefined : jpeg
  }

  return {
    async after(now) {
      const then = shot === undefined ? undefined : await log.shot(page)
      const after = await afterPicture(now)
      if (then === undefined && after === undefined) return
      log.show({
        ...shown,
        ...(after === undefined ? {} : { after }),
        ...(then === undefined ? {} : { then }),
      })
    },
    async arrived() {
      if (log.sent !== null) await picturesThere(page)
      const all = windowOf(page)
      const jpeg = await pictureOf(page, all, 1, AROUND_QUALITY)
      if (jpeg === undefined) return
      const at = await placeOf(page)
      const then = await log.shot(page)
      log.show({
        ...shown,
        site: siteOf(page.url()),
        around: { ...all, jpeg, ...at },
        ...(then === undefined ? {} : { then }),
      })
    },
  }
}

/** The windows pictured on the way to an element, and how far down the page each was. */
export interface Way {
  x: number
  stops: { jpeg: string; at: number; height: number }[]
}

/**
 * Goes to an element that's out of view the way a person does, a window at a time, with a picture of each: the chat
 * shows the page scrolling by. Stops a window short; the caller brings it into view. Nothing to do for one in view.
 */
export async function scrollThere(page: Page, box: Box): Promise<Way | undefined> {
  const view = page.viewportSize() ?? WINDOW
  const middle = box.y + box.height / 2
  if (middle >= 0 && middle <= view.height) return undefined
  const { x, width } = windowOf(page)
  const windows = Math.ceil(Math.abs(middle - view.height / 2) / view.height)
  const way: Way = { x, stops: [] }
  const start = await page.evaluate(() => window.scrollY)
  for (let step = 0; step < windows; step++) {
    // A long way: the first, and the last few.
    if (step > 0 && step <= windows - MAX_STOPS) continue
    const to = start + step * view.height * Math.sign(middle)
    const at = await page.evaluate((top) => {
      window.scrollTo({ top, behavior: "instant" })
      return window.scrollY
    }, to)
    // It isn't the window that scrolls here (a list inside the page), or it's at its end.
    if (Math.abs(at - to) > 2) break
    const jpeg = await pictureOf(page, { x, y: 0, width, height: view.height }, 0.6, 50)
    if (jpeg === undefined) break
    way.stops.push({ jpeg, at, height: view.height })
  }
  return way
}

/** The way there, measured from the piece of page it ended at. */
async function wayTo(page: Page, way: Way, wide: Box): Promise<NonNullable<BrowserTouch["scroll"]>> {
  const end = await page.evaluate(() => window.scrollY).catch(() => null)
  const first = way.stops[0]
  if (end === null || first === undefined || Math.abs(end - first.at) < 60 || Math.abs(way.x - wide.x) > 4)
    return []
  const scroll = way.stops.map(({ jpeg, at, height }) => ({ jpeg, height, top: at - (end + wide.y) }))
  // What was left out of a long way is closed up.
  const [from, next] = scroll
  if (from !== undefined && next !== undefined) {
    from.top = next.top + Math.sign(from.top - next.top) * from.height
  }
  return scroll
}

/** Runs something that scrolls the page, and shows it scrolling. */
export async function filmScroll<T>(tab: Tab, page: Page, scroll: () => Promise<T>): Promise<T> {
  const log = logs.get(tab)?.() ?? null
  if (log === null) return scroll()
  const view = page.viewportSize() ?? WINDOW
  const area = windowOf(page)
  const place = () => page.evaluate(() => window.scrollY).catch(() => null)
  const from = await place()
  const before = await pictureOf(page, area, 0.8, 50)
  const result = await scroll()
  try {
    // The wheel's scrolling goes on after it's turned.
    await page.waitForTimeout(120)
    const to = await place()
    if (from === null || to === null || before === undefined || Math.abs(to - from) < 40) return result
    const jpeg = await pictureOf(page, area, 1, AROUND_QUALITY)
    if (jpeg === undefined) return result
    const tabs = await log.tabs(tab)
    log.justRead = null
    const id = log.next()
    const then = await log.shot(page)
    log.show({
      id,
      kind: "scroll",
      ...(then === undefined ? {} : { shot: { ...then, scroll: { ...then.scroll, y: from } }, then }),
      site: siteOf(page.url()),
      ...(tabs === undefined ? {} : { tabs }),
      around: { ...area, jpeg, page: { url: page.url(), x: 0, y: to } },
      // Further than a window: what's between isn't there, so it's closed up.
      scroll: [
        {
          jpeg: before,
          height: view.height,
          top: Math.max(-view.height, Math.min(view.height, from - to)),
        },
      ],
    })
  } catch {
    // It went to another page meanwhile.
  }
  return result
}

/** The most lines lit up as they're read. */
const MAX_LINES = 24

/**
 * What the agent just read, for the chat to show it being read: the page with its lines of text, and how many words.
 * All of the page, or only `part` of it. Once for a page, until something on it is touched.
 */
export async function noteRead(tab: Tab, page: Page, part?: Locator): Promise<void> {
  const log = logs.get(tab)?.() ?? null
  if (log === null || log.justRead === page.url()) return
  try {
    const view = page.viewportSize() ?? WINDOW
    const look = { most: MAX_LINES, width: view.width, height: view.height }
    const { lines, words } =
      part === undefined
        ? await page.locator("body").evaluate(linesOf, look, { timeout: PICTURE_MS })
        : await part.first().evaluate(linesOf, look, { timeout: PICTURE_MS })
    if (lines.length === 0 || words < 3) return
    const id = log.next()
    const area = windowOf(page)
    const tabs = await log.tabs(tab)
    const jpeg = await pictureOf(page, area, 1.3, AROUND_QUALITY)
    const shot = await log.shot(page)
    log.justRead = page.url()
    log.show({
      id,
      kind: "read",
      ...(shot === undefined ? {} : { shot }),
      site: siteOf(page.url()),
      words,
      ...(tabs === undefined ? {} : { tabs }),
      ...(jpeg === undefined
        ? {}
        : {
            around: { ...area, jpeg, ...(await placeOf(page)) },
            lines,
          }),
    })
  } catch {
    // It went to another page meanwhile, or there's no text: nothing to show.
  }
}

/**
 * Runs in the page: the lines of text in view inside `root`, or in the page's main part when it has one, and how many
 * words it has altogether.
 */
function linesOf(
  root: Element,
  look: { most: number; width: number; height: number },
): { lines: Box[]; words: number } {
  const main = root === document.body ? (document.querySelector("main, article, [role=main]") ?? root) : root
  const lines: Box[] = []
  const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let looked = 0; looked < 3000 && texts.nextNode(); looked++) {
    const node = texts.currentNode
    const parent = node.parentElement
    if (parent === null || (node.textContent ?? "").trim().length < 2) continue
    if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    range.selectNodeContents(node)
    for (const { x, y, width, height } of range.getClientRects()) {
      if (width < 6 || height < 8 || height > 90 || x < 0 || y < 0) continue
      if (x + width > look.width || y + height > look.height) continue
      // Words beside each other are one line, whatever they're in (a link, bold).
      const line = lines.find((one) => {
        const sameLine = Math.abs(one.y + one.height / 2 - y - height / 2) < 6
        return sameLine && x < one.x + one.width + 24 && x + width > one.x - 24
      })
      if (line === undefined) {
        lines.push({ x, y, width, height })
      } else {
        const right = Math.max(line.x + line.width, x + width)
        line.x = Math.min(line.x, x)
        line.width = right - line.x
      }
    }
  }
  const text = (main as HTMLElement).innerText ?? main.textContent ?? ""
  return {
    lines: lines.sort((one, other) => one.y - other.y || one.x - other.x).slice(0, look.most),
    words: text.split(/\s+/).filter(Boolean).length,
  }
}

const WINDOW = { width: 1280, height: 800 }

/** All of the page that's in the window. */
function windowOf(page: Page): Box {
  return { x: 0, y: 0, ...(page.viewportSize() ?? WINDOW) }
}

/** Which page it is and how far it's scrolled, so the chat knows when two pictures are of the same one. */
async function placeOf(page: Page): Promise<{ page?: { url: string; x: number; y: number } }> {
  const at = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY })).catch(() => null)
  return at === null ? {} : { page: { url: page.url(), ...at } }
}

/** The piece of page to show: the element and a little around it, inside the window; a huge one's middle. */
export function areaAround(box: Box, viewport: { width: number; height: number } | null): Box | null {
  const window = viewport ?? WINDOW
  const width = Math.min(box.width + 2 * MARGIN, MAX_WIDTH)
  const height = Math.min(box.height + 2 * MARGIN, MAX_HEIGHT)
  const left = Math.max(0, box.x + box.width / 2 - width / 2)
  const top = Math.max(0, box.y + box.height / 2 - height / 2)
  const area = {
    x: Math.floor(left),
    y: Math.floor(top),
    width: Math.ceil(Math.min(width, window.width - left)),
    height: Math.ceil(Math.min(height, window.height - top)),
  }
  return area.width < 8 || area.height < 8 ? null : area
}

const connections = new WeakMap<Page, Promise<CDPSession>>()

/** A piece of the window as a JPEG (base64), or undefined if it can't be had quickly. */
async function pictureOf(
  page: Page,
  area: Box,
  scale = Math.max(1, Math.min(SCALE, SHARPEST / area.width)),
  quality = QUALITY,
): Promise<string | undefined> {
  const work = async () => {
    const session = await connectionOf(page)
    const { cssVisualViewport: view } = await session.send("Page.getLayoutMetrics")
    const { data } = await session.send("Page.captureScreenshot", {
      format: "jpeg",
      quality,
      // Chromium takes a clip in the document's own pixels: the window's, plus how far it's scrolled.
      clip: { ...area, x: area.x + view.pageX, y: area.y + view.pageY, scale },
    })
    return data
  }
  try {
    return await inTime(PICTURE_MS, work())
  } catch {
    connections.delete(page)
    return undefined
  }
}

function connectionOf(page: Page): Promise<CDPSession> {
  let connection = connections.get(page)
  if (connection === undefined) {
    connection = page.context().newCDPSession(page)
    connections.set(page, connection)
  }
  return connection
}

/** What comes of it, or undefined when it takes too long. */
async function inTime<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** "https://en.wikipedia.org/wiki/X" → "en.wikipedia.org". */
function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return ""
  }
}
