/**
 * The page and locators the agent's REPL code uses: Playwright's API, the
 * way Aside's Asidewright offers it.
 *
 *   await page.goto("news.ycombinator.com")         waits until the page is usable
 *   await page.locator("e12").click()                a ref from snapshot(page) …
 *   await page.locator("f1e3").fill("hi")            … in an iframe too
 *   await page.getByRole("button", { name: "Save" }).click()
 *   await page.keyboard.press("Enter")
 *   display(await page.screenshot())
 *
 * Every action waits for the page to settle afterwards (settle.ts), so the
 * agent never needs sleep() after one. Errors are Playwright's first line,
 * without its call log.
 *
 * A page follows its tab (browserheap), not one Playwright page: a tab that
 * went to sleep and woke up has a new page underneath, so every call asks
 * the tab for its page then. `const docs = page` in one REPL call still works
 * many calls later, after docs has slept. Locators work the same way: each
 * one remembers how it's found (locator("e12").first()), and finds it again
 * on whatever page the tab has now.
 *
 * These are the only objects the REPL's sandbox can reach. The tab and
 * Playwright's objects stay in private fields (#tab, #find), which no code in
 * the sandbox can read, so nothing there leads to the browser context, its
 * cookies, or the rest of the program.
 *
 * Uses:    browserheap (Tab), browser/snapshot.ts (refs), browser/settle.ts, browser/pointer.ts,
 *          browser/touches.ts, playwright-core
 * Used by: browser/sessions.ts, browser/repl.ts
 * Built:   5.6 · following tabs (browserheap)
 */
import { inspect } from "node:util"
import type { Tab } from "browserheap"
import type { Locator, Page } from "playwright-core"
import { notePointer, type PointerNote, pointerWatched } from "./pointer.ts"
import { afterAction, untilUsable } from "./settle.ts"
import { frameOfRef, isRef } from "./snapshot.ts"
import {
  filmScroll,
  noteRead,
  type StartedTouch,
  scrollThere,
  startTouch,
  touchesRecorded,
} from "./touches.ts"

/** How long an action waits for its element (visible, enabled, still). */
export const ACTION_TIMEOUT_MS = 30_000
/** The tallest picture of a page the agent gets. */
export const SCREENSHOT_MAX_HEIGHT = 2_000
/** How long a page gets to load. */
export const NAVIGATION_TIMEOUT_MS = 30_000

type ScreenshotOptions = {
  fullPage?: boolean
  type?: "png" | "jpeg"
  quality?: number
  clip?: { x: number; y: number; width: number; height: number }
}
type ClickOptions = {
  button?: "left" | "right" | "middle"
  clickCount?: number
  modifiers?: Array<"Alt" | "Control" | "ControlOrMeta" | "Meta" | "Shift">
  position?: { x: number; y: number }
  force?: boolean
  timeout?: number
}
type RoleOptions = {
  name?: string | RegExp
  exact?: boolean
  checked?: boolean
  disabled?: boolean
  expanded?: boolean
  level?: number
  pressed?: boolean
  selected?: boolean
  includeHidden?: boolean
}
type TextOptions = { exact?: boolean }

/** How long finding an element for the cursor may take: past it, the action goes on without one. */
const AIM_TIMEOUT_MS = 1_000

/** Characters of answer from the page that make it reading it, not checking something. */
const READING = 200

/** How long looking for an element again after acting on it may take: it's often gone, with the page. */
const AFTER_TIMEOUT_MS = 150

/** What the cursor does to an element (pointer.ts): `text` is what's typed, or the key, or the option picked. */
interface Aim {
  kind: PointerNote["kind"]
  text?: string
}

/** How a locator is found on the tab's page: run again on each call, since the page can change. */
type Find = (page: Page) => Locator

/** A file to upload, read from the agent's files. */
export interface Upload {
  name: string
  mimeType: string
  buffer: Buffer
}

/**
 * Where the element is once it's been acted on, or null if it's gone. Some pages swap a field for a livelier one the
 * moment it's typed in (Wikipedia's search does): then it's the field that has the page's focus now.
 */
async function boxAfter(page: Page, locator: Locator, kind: Aim["kind"]) {
  const box = await locator.boundingBox({ timeout: AFTER_TIMEOUT_MS }).catch(() => null)
  if (box !== null || kind !== "type") return box
  const field = await focusedField(page)
  return field.secret ? null : field.box
}

/** Typing wherever the page has its cursor, with the field shown before and after (after: not a password's). */
async function typedInto(tab: Tab, page: Page, text: string, type: () => Promise<void>): Promise<void> {
  const { box, secret } = await focusedField(page)
  const shown = secret ? "•".repeat(Math.min(text.length, 12)) : text
  const touch = await startTouch(tab, page, { kind: "type", text: shown, ...(box ? { box } : {}) })
  await type()
  if (!secret) await touch?.after((await focusedField(page)).box)
}

/** The field that has the page's focus, if it's a field. One we can't look at is taken for a secret. */
async function focusedField(page: Page): Promise<{ box: Box | null; secret: boolean }> {
  return page
    .evaluate(() => {
      const field = document.activeElement
      if (!(field instanceof HTMLElement)) return { box: null, secret: false }
      const secret = field instanceof HTMLInputElement && field.type === "password"
      if (
        !(
          field instanceof HTMLInputElement ||
          field instanceof HTMLTextAreaElement ||
          field.isContentEditable
        )
      ) {
        return { box: null, secret }
      }
      const { x, y, width, height } = field.getBoundingClientRect()
      return { box: { x, y, width, height }, secret }
    })
    .catch(() => ({ box: null, secret: true }))
}

type Box = { x: number; y: number; width: number; height: number }

/**
 * Reads one of the agent's files for an upload (setInputFiles), as the agent's user, so
 * nothing it can't read itself reaches a page. Absent on a computer without the agent's files.
 */
export type ReadUpload = (path: string) => Upload

export class AgentPage {
  #tab: Tab
  #readUpload: ReadUpload | null
  readonly keyboard: {
    press(key: string): Promise<void>
    type(text: string, options?: { delay?: number }): Promise<void>
    insertText(text: string): Promise<void>
    down(key: string): Promise<void>
    up(key: string): Promise<void>
  }
  readonly mouse: {
    click(x: number, y: number, options?: ClickOptions): Promise<void>
    dblclick(x: number, y: number): Promise<void>
    move(x: number, y: number, options?: { steps?: number }): Promise<void>
    down(): Promise<void>
    up(): Promise<void>
    wheel(deltaX: number, deltaY: number): Promise<void>
  }

  constructor(tab: Tab, readUpload: ReadUpload | null = null) {
    this.#tab = tab
    this.#readUpload = readUpload
    this.keyboard = {
      press: (key) => {
        this.#note({ kind: "press", label: key })
        return this.#settled(async (page) => {
          const { box } = await focusedField(page)
          await startTouch(this.#tab, page, { kind: "press", text: key, ...(box ? { box } : {}) })
          await page.keyboard.press(key)
        })
      },
      type: (text, options) => {
        this.#note({ kind: "type", label: text })
        return this.#settled(async (page) => {
          await typedInto(this.#tab, page, text, () =>
            page.keyboard.type(text, { delay: options?.delay ?? 12 }),
          )
        })
      },
      insertText: (text) => {
        this.#note({ kind: "type", label: text })
        return this.#settled(async (page) => {
          await typedInto(this.#tab, page, text, () => page.keyboard.insertText(text))
        })
      },
      down: (key) => this.#withPage((page) => page.keyboard.down(key)),
      up: (key) => this.#withPage((page) => page.keyboard.up(key)),
    }
    this.mouse = {
      click: (x, y, options) => {
        this.#note({ kind: (options?.clickCount ?? 1) > 1 ? "dblclick" : "click", x, y })
        return this.#settled((page) =>
          page.mouse.click(x, y, { button: options?.button, clickCount: options?.clickCount }),
        )
      },
      dblclick: (x, y) => {
        this.#note({ kind: "dblclick", x, y })
        return this.#settled((page) => page.mouse.dblclick(x, y))
      },
      move: (x, y, options) => {
        this.#note({ kind: "move", x, y })
        return this.#withPage((page) => page.mouse.move(x, y, options))
      },
      down: () => this.#withPage((page) => page.mouse.down()),
      up: () => this.#settled((page) => page.mouse.up()),
      wheel: (deltaX, deltaY) => {
        this.#note({ kind: "scroll", deltaY })
        return this.#settled((page) => filmScroll(this.#tab, page, () => page.mouse.wheel(deltaX, deltaY)))
      },
    }
  }

  /** Tells whoever watches the tab what the pointer or keys are about to do (pointer.ts). */
  #note(note: PointerNote): void {
    if (pointerWatched(this.#tab)) notePointer(this.#tab, note)
  }

  /** The tab's Playwright page now, waking the tab if it sleeps. For the session (never handed to the sandbox). */
  static unwrap(page: AgentPage): Promise<Page> {
    return page.#tab.page()
  }

  /** The agent has the page's text now: the chat shows it being read. */
  static async noteRead(page: AgentPage): Promise<void> {
    await noteRead(page.#tab, await page.#tab.page())
  }

  /** The tab, for the session (never handed to the sandbox). */
  static tabOf(page: AgentPage): Tab {
    return page.#tab
  }

  /** Runs `work` on the tab's page now, with Playwright's error made plain. */
  #withPage<T>(work: (page: Page) => Promise<T>): Promise<T> {
    return withPlainError(async () => work(await this.#tab.page()))
  }

  /** Like #withPage, then waits for the page to settle after the action. */
  #settled<T>(action: (page: Page) => Promise<T>): Promise<T> {
    return this.#withPage((page) => afterAction(page, () => action(page)))
  }

  /** Where the tab is. Doesn't wake it. */
  url(): string {
    return this.#tab.livePage?.url() ?? this.#tab.url
  }

  /** The tab's title. A sleeping tab answers with the title it had, without waking. */
  async title(): Promise<string> {
    const live = this.#tab.livePage
    if (live === null) {
      return this.#tab.saved?.title ?? ""
    }
    return live.title()
  }

  isClosed(): boolean {
    return this.#tab.closed
  }

  async goto(url: string): Promise<void> {
    const address = webAddress(url)
    this.#note({ kind: "go", label: address })
    await this.#withPage(async (page) => {
      const touch = await startTouch(this.#tab, page, { kind: "go", text: address })
      await page.goto(address, { waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS })
      await untilUsable(page)
      await touch?.arrived()
    })
  }

  /**
   * The size the page is laid out at: { width: 390, height: 844 } to see it
   * as a phone does. A tab that sleeps wakes at the usual size again.
   */
  async setViewportSize(size: { width: number; height: number }): Promise<void> {
    const width = Math.round(Math.min(Math.max(size.width, 240), 3840))
    const height = Math.round(Math.min(Math.max(size.height, 240), 2160))
    await this.#settled((page) => page.setViewportSize({ width, height }))
  }

  async goBack(): Promise<void> {
    await this.#settled((page) =>
      page.goBack({ waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS }),
    )
  }

  async goForward(): Promise<void> {
    await this.#settled((page) =>
      page.goForward({ waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS }),
    )
  }

  async reload(): Promise<void> {
    await this.#withPage(async (page) => {
      await page.reload({ waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS })
      await untilUsable(page)
    })
  }

  /** A ref from snapshot() (e12, f1e3), or any Playwright selector. */
  locator(selector: string): AgentLocator {
    const described = `locator(${JSON.stringify(selector)})`
    if (isRef(selector)) {
      return new AgentLocator(
        this.#tab,
        (page) => frameOfRef(page, selector).locator(`oref=${selector}`),
        described,
        selector,
        this.#readUpload,
      )
    }
    return this.#locatorBy((page) => page.locator(selector), described)
  }

  #locatorBy(find: Find, described: string): AgentLocator {
    return new AgentLocator(this.#tab, find, described, null, this.#readUpload)
  }

  getByRole(role: string, options?: RoleOptions): AgentLocator {
    return this.#locatorBy(
      (page) => page.getByRole(role as Parameters<Page["getByRole"]>[0], options),
      `getByRole(${JSON.stringify(role)})`,
    )
  }

  getByText(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#locatorBy((page) => page.getByText(text, options), `getByText(${String(text)})`)
  }

  getByLabel(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#locatorBy((page) => page.getByLabel(text, options), `getByLabel(${String(text)})`)
  }

  getByPlaceholder(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#locatorBy(
      (page) => page.getByPlaceholder(text, options),
      `getByPlaceholder(${String(text)})`,
    )
  }

  getByAltText(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#locatorBy((page) => page.getByAltText(text, options), `getByAltText(${String(text)})`)
  }

  getByTitle(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#locatorBy((page) => page.getByTitle(text, options), `getByTitle(${String(text)})`)
  }

  getByTestId(id: string): AgentLocator {
    return this.#locatorBy((page) => page.getByTestId(id), `getByTestId(${JSON.stringify(id)})`)
  }

  // Playwright's page-level shortcuts: page.click(selector) is page.locator(selector).click().

  click(selector: string, options?: ClickOptions): Promise<void> {
    return this.locator(selector).click(options)
  }

  dblclick(selector: string, options?: ClickOptions): Promise<void> {
    return this.locator(selector).dblclick(options)
  }

  fill(selector: string, value: string): Promise<void> {
    return this.locator(selector).fill(value)
  }

  type(selector: string, text: string, options?: { delay?: number }): Promise<void> {
    return this.locator(selector).pressSequentially(text, options)
  }

  press(selector: string, key: string): Promise<void> {
    return this.locator(selector).press(key)
  }

  check(selector: string): Promise<void> {
    return this.locator(selector).check()
  }

  uncheck(selector: string): Promise<void> {
    return this.locator(selector).uncheck()
  }

  hover(selector: string): Promise<void> {
    return this.locator(selector).hover()
  }

  focus(selector: string): Promise<void> {
    return this.locator(selector).focus()
  }

  selectOption(selector: string, values: string | string[]): Promise<string[]> {
    return this.locator(selector).selectOption(values)
  }

  textContent(selector: string): Promise<string | null> {
    return this.locator(selector).textContent()
  }

  innerText(selector: string): Promise<string> {
    return this.locator(selector).innerText()
  }

  inputValue(selector: string): Promise<string> {
    return this.locator(selector).inputValue()
  }

  getAttribute(selector: string, name: string): Promise<string | null> {
    return this.locator(selector).getAttribute(name)
  }

  isVisible(selector: string): Promise<boolean> {
    return this.locator(selector).isVisible()
  }

  setInputFiles(selector: string, files: string | string[]): Promise<void> {
    return this.locator(selector).setInputFiles(files)
  }

  dragAndDrop(source: string, target: string): Promise<void> {
    return this.locator(source).dragTo(this.locator(target))
  }

  /** Playwright's element handles, as locators: the first match, or null when nothing matches now. */
  async $(selector: string): Promise<AgentLocator | null> {
    const found = this.locator(selector).first()
    return (await found.count()) > 0 ? found : null
  }

  /** Every match now, as locators. */
  $$(selector: string): Promise<AgentLocator[]> {
    return this.locator(selector).all()
  }

  $eval(selector: string, pageFunction: string, arg?: unknown): Promise<unknown> {
    return this.locator(selector).first().evaluate(pageFunction, arg)
  }

  $$eval(selector: string, pageFunction: string, arg?: unknown): Promise<unknown> {
    return this.locator(selector).evaluateAll(pageFunction, arg)
  }

  /** Closes this tab, as closeTab(page) does. */
  async close(): Promise<void> {
    await this.#tab.close()
  }

  async waitForSelector(
    selector: string,
    options?: { state?: "attached" | "detached" | "visible" | "hidden"; timeout?: number },
  ): Promise<void> {
    await this.locator(selector).waitFor(options)
  }

  async waitForLoadState(
    state?: "load" | "domcontentloaded" | "networkidle",
    options?: { timeout?: number },
  ): Promise<void> {
    await this.#withPage((page) =>
      page.waitForLoadState(state, { timeout: options?.timeout ?? NAVIGATION_TIMEOUT_MS }),
    )
  }

  async waitForURL(url: string | RegExp, options?: { timeout?: number }): Promise<void> {
    await this.#withPage((page) =>
      page.waitForURL(url, {
        timeout: options?.timeout ?? NAVIGATION_TIMEOUT_MS,
        waitUntil: "domcontentloaded",
      }),
    )
  }

  /**
   * Waits until a function (or an expression) in the page comes out truthy, checked on each frame, and returns
   * what it came out as. The REPL hands functions over as their source.
   */
  async waitForFunction(
    pageFunction: string,
    arg?: unknown,
    options?: { timeout?: number; polling?: number | "raf" },
  ): Promise<unknown> {
    return this.#withPage(async (page) => {
      const handle = await page.waitForFunction(callable(pageFunction, arg), undefined, {
        timeout: options?.timeout ?? ACTION_TIMEOUT_MS,
        polling: options?.polling,
      })
      const value = await handle.jsonValue().catch(() => true)
      await handle.dispose()
      return value
    })
  }

  async waitForTimeout(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms))
  }

  /** Runs a function (or an expression) in the page. The REPL hands functions over as their source. */
  async evaluate(pageFunction: string, arg?: unknown): Promise<unknown> {
    return this.#withPage(async (page) => {
      const run = (): Promise<unknown> => page.evaluate(callable(pageFunction, arg))
      if (/\bscroll/.test(pageFunction)) return filmScroll(this.#tab, page, run)
      const found = await run()
      // Something short is a check; a lot is the page being read.
      if ((JSON.stringify(found)?.length ?? 0) > READING) await noteRead(this.#tab, page)
      return found
    })
  }

  content(): Promise<string> {
    return this.#withPage(async (page) => {
      await noteRead(this.#tab, page)
      return page.content()
    })
  }

  /** A full page is cut at SCREENSHOT_MAX_HEIGHT: about the most a model sees of one image. */
  async screenshot(options?: ScreenshotOptions): Promise<Buffer> {
    return this.#withPage(async (page) => {
      let clip = options?.clip
      if (options?.fullPage === true && clip === undefined) {
        const size = await page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          height: document.documentElement.scrollHeight,
        }))
        if (size.height > SCREENSHOT_MAX_HEIGHT) {
          clip = { x: 0, y: 0, width: size.width, height: SCREENSHOT_MAX_HEIGHT }
        }
      }
      return page.screenshot({
        fullPage: options?.fullPage,
        type: options?.type ?? "jpeg",
        quality: options?.quality ?? (options?.type === "png" ? undefined : 80),
        clip,
      })
    })
  }

  [inspect.custom](): string {
    return `Page(${this.url()})`
  }
}

export class AgentLocator {
  #tab: Tab
  #find: Find
  /** How it was made, like locator("e12").first(), to show the agent. */
  #described: string
  /** The ref it was made from (e12), so a stale one fails at once instead of waiting. */
  #ref: string | null
  #readUpload: ReadUpload | null

  constructor(
    tab: Tab,
    find: Find,
    described: string,
    ref: string | null = null,
    readUpload: ReadUpload | null = null,
  ) {
    this.#tab = tab
    this.#find = find
    this.#described = described
    this.#ref = ref
    this.#readUpload = readUpload
  }

  /** `aim`: what the pointer does to the element, told to whoever watches (pointer.ts) just before it's done. */
  #act<T>(action: (locator: Locator) => Promise<T>, aim?: Aim): Promise<T> {
    return withPlainError(async () => {
      const page = await this.#tab.page()
      const locator = this.#find(page)
      await this.#refExists(locator)
      let touch: StartedTouch | null = null
      if (aim !== undefined && (pointerWatched(this.#tab) || touchesRecorded(this.#tab))) {
        touch = await this.#aim(page, locator, aim)
      }
      const result = await afterAction(page, () => action(locator))
      if (touch !== null && aim !== undefined) {
        await touch.after(await boxAfter(page, locator, aim.kind))
      }
      return result
    })
  }

  /**
   * Where the element is, for the cursor and for its picture: scrolled into view first (as the action would), its box,
   * and its name. Returns its touch, to finish once it's been acted on (none for a password: what's in it stays there).
   * Quick or not at all: an element that isn't there yet gets no cursor, and the action waits for it as ever.
   */
  async #aim(page: Page, locator: Locator, aim: Aim): Promise<StartedTouch | null> {
    try {
      const before = await locator.boundingBox({ timeout: AIM_TIMEOUT_MS })
      const filmed = before !== null && aim.kind !== "move" && touchesRecorded(this.#tab)
      const way = filmed ? await scrollThere(page, before) : undefined
      await locator.scrollIntoViewIfNeeded({ timeout: AIM_TIMEOUT_MS })
      const box = await locator.boundingBox({ timeout: AIM_TIMEOUT_MS })
      if (box === null) return null
      const seen = await locator.evaluate(
        (element) => {
          const field = element as HTMLInputElement
          const name =
            element.getAttribute("aria-label") ||
            (element as HTMLElement).innerText ||
            element.getAttribute("placeholder") ||
            element.getAttribute("title") ||
            element.getAttribute("alt") ||
            (typeof field.value === "string" ? field.value : "") ||
            ""
          const style = getComputedStyle(element)
          const clear = (color: string) => color === "transparent" || /^rgba\(.*[,/] ?0\)$/.test(color)
          const plain =
            clear(style.backgroundColor) &&
            style.backgroundImage === "none" &&
            style.borderTopWidth === "0px" &&
            style.borderBottomWidth === "0px" &&
            !element.matches("img, svg, video, canvas, input, textarea, select")
          let ground: Element | null = element
          while (ground !== null && clear(getComputedStyle(ground).backgroundColor))
            ground = ground.parentElement
          const corner = Number.parseFloat(style.borderTopLeftRadius) || 0
          const { height } = element.getBoundingClientRect()
          return {
            name: name.trim().replace(/\s+/g, " ").slice(0, 48),
            secret: field.type === "password",
            look: {
              radius: Math.min(
                height / 2,
                style.borderTopLeftRadius.includes("%") ? (corner / 100) * height : corner,
              ),
              plain,
              ground: ground === null ? "white" : getComputedStyle(ground).backgroundColor,
            },
          }
        },
        undefined,
        { timeout: AIM_TIMEOUT_MS },
      )
      const typed =
        aim.text === undefined
          ? undefined
          : seen.secret
            ? "•".repeat(Math.min(aim.text.length, 12))
            : aim.text
      notePointer(this.#tab, {
        kind: aim.kind,
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        box,
        label: (typed ?? seen.name) || undefined,
      })
      if (aim.kind === "move") return null
      const touch = await startTouch(
        this.#tab,
        page,
        {
          kind: aim.kind,
          ...(seen.name === "" ? {} : { name: seen.name }),
          ...(typed === undefined ? {} : { text: typed }),
          look: seen.look,
          box,
        },
        way,
      )
      return seen.secret ? null : touch
    } catch {
      // Not there yet, or more than one: no cursor this time.
      return null
    }
  }

  /** The same for its words: the chat shows them being read. */
  #readText<T>(read: (locator: Locator) => Promise<T>): Promise<T> {
    return this.#read(async (locator) => {
      const words = await read(locator)
      if (words !== null) await noteRead(this.#tab, await this.#tab.page(), locator)
      return words
    })
  }

  #read<T>(read: (locator: Locator) => Promise<T>): Promise<T> {
    return withPlainError(async () => {
      const page = await this.#tab.page()
      const locator = this.#find(page)
      await this.#refExists(locator)
      return read(locator)
    })
  }

  async #refExists(locator: Locator): Promise<void> {
    if (this.#ref !== null && (await locator.count()) === 0) {
      throw new Error(
        `There's no element ${this.#ref} on the page any more. Take a new snapshot and use its refs.`,
      )
    }
  }

  /** A narrower locator: found by finding this one, then `narrow`. */
  #narrow(narrow: (locator: Locator) => Locator, described: string): AgentLocator {
    const find = this.#find
    return new AgentLocator(
      this.#tab,
      (page) => narrow(find(page)),
      `${this.#described}.${described}`,
      null,
      this.#readUpload,
    )
  }

  // Actions: they wait for the element (visible, enabled, still, not covered), then for the page to settle.

  click(options?: ClickOptions): Promise<void> {
    return this.#act((locator) => locator.click({ timeout: ACTION_TIMEOUT_MS, ...options }), {
      kind: (options?.clickCount ?? 1) > 1 ? "dblclick" : "click",
    })
  }

  dblclick(options?: ClickOptions): Promise<void> {
    return this.#act((locator) => locator.dblclick({ timeout: ACTION_TIMEOUT_MS, ...options }), {
      kind: "dblclick",
    })
  }

  fill(value: string): Promise<void> {
    return this.#act((locator) => locator.fill(value, { timeout: ACTION_TIMEOUT_MS }), {
      kind: "type",
      text: value,
    })
  }

  clear(): Promise<void> {
    return this.#act((locator) => locator.clear({ timeout: ACTION_TIMEOUT_MS }), { kind: "click" })
  }

  pressSequentially(text: string, options?: { delay?: number }): Promise<void> {
    return this.#act(
      (locator) =>
        locator.pressSequentially(text, { delay: options?.delay ?? 12, timeout: ACTION_TIMEOUT_MS }),
      { kind: "type", text },
    )
  }

  /** Playwright's older name for pressSequentially. */
  type(text: string, options?: { delay?: number }): Promise<void> {
    return this.pressSequentially(text, options)
  }

  press(key: string): Promise<void> {
    return this.#act((locator) => locator.press(key, { timeout: ACTION_TIMEOUT_MS }), {
      kind: "press",
      text: key,
    })
  }

  check(): Promise<void> {
    return this.#act((locator) => locator.check({ timeout: ACTION_TIMEOUT_MS }), { kind: "click" })
  }

  uncheck(): Promise<void> {
    return this.#act((locator) => locator.uncheck({ timeout: ACTION_TIMEOUT_MS }), { kind: "click" })
  }

  setChecked(checked: boolean): Promise<void> {
    return this.#act((locator) => locator.setChecked(checked, { timeout: ACTION_TIMEOUT_MS }), {
      kind: "click",
    })
  }

  selectOption(values: string | string[]): Promise<string[]> {
    return this.#act((locator) => locator.selectOption(values, { timeout: ACTION_TIMEOUT_MS }), {
      kind: "click",
      text: [values].flat().join(", "),
    })
  }

  hover(): Promise<void> {
    return this.#act((locator) => locator.hover({ timeout: ACTION_TIMEOUT_MS }), { kind: "move" })
  }

  focus(): Promise<void> {
    return this.#act((locator) => locator.focus({ timeout: ACTION_TIMEOUT_MS }), { kind: "move" })
  }

  blur(): Promise<void> {
    return this.#act((locator) => locator.blur({ timeout: ACTION_TIMEOUT_MS }))
  }

  scrollIntoViewIfNeeded(): Promise<void> {
    return this.#act((locator) => locator.scrollIntoViewIfNeeded({ timeout: ACTION_TIMEOUT_MS }))
  }

  dispatchEvent(type: string): Promise<void> {
    return this.#act((locator) => locator.dispatchEvent(type, undefined, { timeout: ACTION_TIMEOUT_MS }))
  }

  /**
   * Uploads the agent's files (paths in its workspace) through this file input. A button or
   * link that opens a file picker works too: it's clicked, and the files go to the picker.
   */
  setInputFiles(files: string | string[]): Promise<void> {
    const readUpload = this.#readUpload
    if (readUpload === null) {
      return Promise.reject(
        new Error("This browser can't upload files: this computer has no files of yours."),
      )
    }
    let uploads: Upload[]
    try {
      uploads = [files].flat().map((path) => readUpload(String(path)))
    } catch (error) {
      return Promise.reject(error)
    }
    return withPlainError(async () => {
      const page = await this.#tab.page()
      const locator = this.#find(page)
      await this.#refExists(locator)
      const isFileInput = await locator.evaluate(
        (element) => element instanceof HTMLInputElement && element.type === "file",
        undefined,
        { timeout: ACTION_TIMEOUT_MS },
      )
      await afterAction(page, async () => {
        if (isFileInput) {
          await locator.setInputFiles(uploads, { timeout: ACTION_TIMEOUT_MS })
          return
        }
        const [chooser] = await Promise.all([
          page.waitForEvent("filechooser", { timeout: ACTION_TIMEOUT_MS }),
          locator.click({ timeout: ACTION_TIMEOUT_MS }),
        ])
        await chooser.setFiles(uploads, { timeout: ACTION_TIMEOUT_MS })
      })
    })
  }

  /** Drags this element onto another. */
  dragTo(target: AgentLocator): Promise<void> {
    if (!(target instanceof AgentLocator)) {
      return Promise.reject(new TypeError("dragTo() takes a locator: page.locator('e5')."))
    }
    return this.#act(async (locator) => {
      const page = await this.#tab.page()
      await locator.dragTo(target.#find(page), { timeout: ACTION_TIMEOUT_MS })
    })
  }

  // Reads.

  textContent(): Promise<string | null> {
    return this.#readText((locator) => locator.textContent({ timeout: ACTION_TIMEOUT_MS }))
  }

  innerText(): Promise<string> {
    return this.#readText((locator) => locator.innerText({ timeout: ACTION_TIMEOUT_MS }))
  }

  innerHTML(): Promise<string> {
    return this.#readText((locator) => locator.innerHTML({ timeout: ACTION_TIMEOUT_MS }))
  }

  inputValue(): Promise<string> {
    return this.#read((locator) => locator.inputValue({ timeout: ACTION_TIMEOUT_MS }))
  }

  getAttribute(name: string): Promise<string | null> {
    return this.#read((locator) => locator.getAttribute(name, { timeout: ACTION_TIMEOUT_MS }))
  }

  allTextContents(): Promise<string[]> {
    return this.#readText((locator) => locator.allTextContents())
  }

  allInnerTexts(): Promise<string[]> {
    return this.#readText((locator) => locator.allInnerTexts())
  }

  isVisible(): Promise<boolean> {
    return this.#read((locator) => locator.isVisible())
  }

  isHidden(): Promise<boolean> {
    return this.#read((locator) => locator.isHidden())
  }

  isEnabled(): Promise<boolean> {
    return this.#read((locator) => locator.isEnabled({ timeout: ACTION_TIMEOUT_MS }))
  }

  isDisabled(): Promise<boolean> {
    return this.#read((locator) => locator.isDisabled({ timeout: ACTION_TIMEOUT_MS }))
  }

  isChecked(): Promise<boolean> {
    return this.#read((locator) => locator.isChecked({ timeout: ACTION_TIMEOUT_MS }))
  }

  isEditable(): Promise<boolean> {
    return this.#read((locator) => locator.isEditable({ timeout: ACTION_TIMEOUT_MS }))
  }

  count(): Promise<number> {
    return this.#read((locator) => locator.count())
  }

  boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> {
    return this.#read((locator) => locator.boundingBox({ timeout: ACTION_TIMEOUT_MS }))
  }

  async waitFor(options?: {
    state?: "attached" | "detached" | "visible" | "hidden"
    timeout?: number
  }): Promise<void> {
    await this.#read((locator) => locator.waitFor({ timeout: ACTION_TIMEOUT_MS, ...options }))
  }

  async evaluate(pageFunction: string, arg?: unknown): Promise<unknown> {
    return this.#read((locator) => locator.evaluate(elementCallable(pageFunction), arg))
  }

  /** Runs a function in the page with every element this finds (an array), and returns what it returns. */
  async evaluateAll(pageFunction: string, arg?: unknown): Promise<unknown> {
    return this.#read((locator) => locator.evaluateAll(elementCallable(pageFunction), arg))
  }

  /** A picture of just this element (JPEG unless you ask for PNG). */
  screenshot(options?: { type?: "png" | "jpeg"; quality?: number }): Promise<Buffer> {
    return this.#read((locator) =>
      locator.screenshot({
        type: options?.type ?? "jpeg",
        quality: options?.quality ?? (options?.type === "png" ? undefined : 80),
        timeout: ACTION_TIMEOUT_MS,
      }),
    )
  }

  // Narrowing.

  first(): AgentLocator {
    return this.#narrow((locator) => locator.first(), "first()")
  }

  last(): AgentLocator {
    return this.#narrow((locator) => locator.last(), "last()")
  }

  nth(index: number): AgentLocator {
    return this.#narrow((locator) => locator.nth(index), `nth(${index})`)
  }

  locator(selector: string): AgentLocator {
    return this.#narrow((locator) => locator.locator(selector), `locator(${JSON.stringify(selector)})`)
  }

  filter(options: { hasText?: string | RegExp; hasNotText?: string | RegExp }): AgentLocator {
    return this.#narrow((locator) => locator.filter(options), "filter()")
  }

  getByRole(role: string, options?: RoleOptions): AgentLocator {
    return this.#narrow(
      (locator) => locator.getByRole(role as Parameters<Locator["getByRole"]>[0], options),
      `getByRole(${JSON.stringify(role)})`,
    )
  }

  getByText(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#narrow((locator) => locator.getByText(text, options), `getByText(${String(text)})`)
  }

  getByLabel(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#narrow((locator) => locator.getByLabel(text, options), `getByLabel(${String(text)})`)
  }

  getByPlaceholder(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#narrow(
      (locator) => locator.getByPlaceholder(text, options),
      `getByPlaceholder(${String(text)})`,
    )
  }

  getByAltText(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#narrow((locator) => locator.getByAltText(text, options), `getByAltText(${String(text)})`)
  }

  getByTitle(text: string | RegExp, options?: TextOptions): AgentLocator {
    return this.#narrow((locator) => locator.getByTitle(text, options), `getByTitle(${String(text)})`)
  }

  getByTestId(id: string): AgentLocator {
    return this.#narrow((locator) => locator.getByTestId(id), `getByTestId(${JSON.stringify(id)})`)
  }

  /** One locator for each element found now, by its position (nth). */
  async all(): Promise<AgentLocator[]> {
    const count = await this.#read((locator) => locator.count())
    const each: AgentLocator[] = []
    for (let index = 0; index < count; index++) {
      each.push(this.nth(index))
    }
    return each
  }

  [inspect.custom](): string {
    return `Locator(${this.#described})`
  }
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
 * The address, if it's one an agent may open: the web, or a page written in the address itself (data:).
 * Never file: or the browser's own pages: on your own machine that would be reading your files, and on a
 * cloud computer the program's, which holds the computer's token.
 */
export function webAddress(url: string): string {
  const address = addressOf(url)
  if (!/^(https?:|data:|about:blank$)/i.test(address)) {
    throw new Error("This browser only opens web addresses (http or https).")
  }
  return address
}

/**
 * Something page.evaluate can run: a function's source becomes a call with
 * its argument; anything else is an expression.
 */
function callable(source: string, arg: unknown): string {
  const trimmed = source.trim()
  if (/^(async\s+)?(function\b|\(|[\w$]+\s*=>)/.test(trimmed)) {
    // Starting with "(" is a function ("(x) => …") or just an expression in brackets ("(document.title)",
    // "({ a: 1 })"): which one only the page can tell, so a function is called and anything else is its value.
    return `(() => { const __f = (${trimmed}); return typeof __f === "function" ? __f(${JSON.stringify(arg ?? null)}) : __f })()`
  }
  return trimmed
}

/** For locator.evaluate, which calls it with the element: always a function. */
function elementCallable<On>(source: string): (on: On, arg: unknown) => unknown {
  const trimmed = source.trim()
  const text = /^(async\s+)?(function\b|\(|[\w$]+\s*=>)/.test(trimmed) ? trimmed : `() => (${trimmed})`
  // Playwright calls a function with the element, but runs a string as an expression (which would only
  // make the function, never call it). So: a function, sent to the page as its text, which is the source.
  const fn = () => undefined
  fn.toString = () => text
  return fn
}

/** Playwright's error, with only the reasons from its call log (plainError). */
async function withPlainError<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(plainError(error.message))
    }
    throw error
  }
}

/** Call-log lines that say nothing about why: Playwright's retrying and scrolling. */
const CALL_LOG_NOISE =
  /^(attempting \w+ action|retrying \w+ action|waiting \d+ms|waiting for element to be .*|element is visible, enabled and stable|scrolling into view if needed|done scrolling)$/

/** How many of a call log's reasons are kept: the latest. */
const CALL_LOG_REASONS = 5

/**
 * Playwright's message without the method's name, and its call log cut to
 * what the agent can act on: what it waited for, what that found, and why
 * the action never happened ("<div class="backdrop"> intercepts pointer
 * events", "element is not enabled"), each once. Nothing found says so.
 */
export function plainError(message: string): string {
  const [head = message, log] = message.split("\nCall log:")
  const text = head.trim().replace(/^(locator|page|frame|keyboard|mouse)\.\w+: /, "")
  if (log === undefined) {
    return text
  }
  const lines = log
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/^(\d+ × |- )/, "")
        .trim(),
    )
    .filter((line) => line !== "" && !CALL_LOG_NOISE.test(line))
  const reasons = [...new Set(lines)].slice(-CALL_LOG_REASONS).map((line) => clipLine(line, 200))
  if (reasons.length === 0) {
    return text
  }
  const found = lines.some((line) => line.startsWith("locator resolved to"))
  const nothing = found || !lines[0]?.startsWith("waiting for") ? "" : "\n  - nothing on the page matched it"
  return `${text}\n${reasons.map((line) => `  - ${line}`).join("\n")}${nothing}`
}

function clipLine(line: string, max: number): string {
  return line.length <= max ? line : `${line.slice(0, max)}…`
}
