/**
 * One page of the film, as a window: the page itself in a frame that can run nothing, scrolled, typed in and pressed
 * from outside. Under it, a picture of it, for until it's there or when there's no page to draw.
 *
 *   const frame = new PageFrame(view, files)
 *   stage.append(frame.window)
 *   frame.place(left, top, scale, opacity, still)     where it is, each time the film is drawn
 *   frame.show(view, scroll)                          which state it's in: scrolled, its fields filled in
 *   frame.type(typing, 12) · frame.press(box, 0.6)    the field, twelve letters in · the button, half down
 *   frame.words(lines)                                the words on those lines, to be moved one by one
 *
 * Everything is found by where it is: the page that was written out has no names for things. Not React: the film draws
 * sixty times a second.
 *
 * Uses:    page-files.ts, timeline.ts
 * Used by: FilmStage.tsx
 */
import type { PagePlace } from "@app/protocol"
import { pictureUrl } from "../../../lib/picture-url.ts"
import type { PageFiles } from "./page-files.ts"
import type { Box, View } from "./timeline.ts"

/** The words of some lines, each by itself so it can be moved; `close` puts the page back together. */
export interface Words {
  /** `along`: how far along its line it is, from 0 to 1. */
  list: { element: HTMLElement; line: number; along: number }[]
  close(): void
}

/** A page not there by then goes on as a picture. */
const LATE_MS = 6_000

export class PageFrame {
  readonly window: HTMLDivElement
  /** It's there, or never will be: the film can go on. */
  readonly settled: Promise<void>
  ready = false
  private frame: HTMLIFrameElement | null = null
  private patch: HTMLImageElement | null = null
  private shown: View | null = null
  private scrolled = Number.NaN
  private sharpAt = 0
  private filled: { field: Field; value: string; checked: boolean }[] = []
  private typing: { box: Box; field: Field | null; caret: HTMLSpanElement } | null = null
  private pressed: HTMLElement | null = null

  constructor(view: View, files: PageFiles) {
    this.window = document.createElement("div")
    this.window.className = "film-window"
    this.window.style.width = `${view.width}px`
    this.window.style.height = `${view.height}px`
    if (view.picture !== undefined) {
      const picture = new Image()
      picture.className = "film-picture"
      picture.src = pictureUrl(view.picture)
      picture.alt = ""
      this.window.append(picture)
    }
    this.settled = view.shot === undefined ? Promise.resolve() : this.open(view, files)
  }

  private async open(view: View, files: PageFiles): Promise<void> {
    if (view.shot === undefined) return
    try {
      const html = await files.page(view.shot)
      const frame = document.createElement("iframe")
      // No allow-scripts: nothing in it ever runs. Same origin, so the film can reach in.
      frame.setAttribute("sandbox", "allow-same-origin")
      frame.className = "film-page"
      frame.tabIndex = -1
      frame.title = ""
      frame.width = String(view.width)
      frame.height = String(view.height)
      const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }))
      frame.srcdoc = html
      this.window.append(frame)
      await inTime(loaded, LATE_MS)
      const page = frame.contentDocument
      if (page?.body == null) throw new Error("The page didn't open")
      await inTime(page.fonts.ready, 800)
      this.frame = frame
      this.ready = true
      this.shown = null
      this.scrolled = Number.NaN
      frame.style.opacity = "1"
    } catch {
      this.frame = null
    }
  }

  close(): void {
    this.window.remove()
  }

  /** `moving`: kept as it's drawn while it grows and shrinks, which is quick; drawn sharp again now and then, and at the end. */
  place(left: number, top: number, scale: number, opacity: number, moving: boolean, depth: number): void {
    const { style } = this.window
    style.transform = `translate(${left}px, ${top}px) scale(${scale})`
    style.opacity = String(opacity)
    style.zIndex = String(depth)
    style.visibility = opacity <= 0.001 ? "hidden" : "visible"
    const grown = this.sharpAt === 0 ? 9 : scale / this.sharpAt
    if (!moving || grown > 1.4 || grown < 0.4) {
      style.willChange = "auto"
      this.sharpAt = scale
    } else {
      style.willChange = "transform"
    }
  }

  show(view: View, scroll: number): void {
    const page = this.frame?.contentDocument
    if (this.shown !== view) {
      this.shown = view
      this.changed(view)
      this.typed()
      this.press(null, 0)
      if (page != null) this.fill(page, view)
    }
    if (page != null && scroll !== this.scrolled) {
      this.scrolled = scroll
      this.frame?.contentWindow?.scrollTo({
        left: view.shot?.scroll.x ?? 0,
        top: scroll,
        behavior: "instant",
      })
    }
  }

  /** How the element looks now, over the picture. */
  private changed({ patch }: View): void {
    this.patch?.remove()
    this.patch = null
    if (patch === undefined) return
    const image = new Image()
    image.className = "film-patch"
    image.src = pictureUrl(patch.jpeg)
    image.alt = ""
    Object.assign(image.style, inPixels(patch.box))
    this.window.append(image)
    this.patch = image
  }

  private fill(page: Document, view: View): void {
    for (const { field, value, checked } of this.filled) {
      field.value = value
      if ("checked" in field) field.checked = checked
    }
    this.filled = []
    const { fields = [], scrolled = [] } = view.shot ?? {}
    const down = view.shot?.scroll.y ?? 0
    if (fields.length + scrolled.length > 0) {
      // They were measured from the top of the page.
      this.frame?.contentWindow?.scrollTo({ top: 0, left: 0, behavior: "instant" })
      this.scrolled = Number.NaN
    }
    for (const place of scrolled) {
      nearest<HTMLElement>(page, place, down)?.scrollTo({
        left: place.left,
        top: place.top,
        behavior: "instant",
      })
    }
    for (const place of fields) {
      const field = nearest<Field>(page, place, down)
      if (field === null) continue
      this.keep(field)
      if (place.checked !== undefined && "checked" in field) field.checked = place.checked
      if (place.value !== undefined) field.value = place.value
    }
  }

  private keep(field: Field): void {
    if (this.filled.some((one) => one.field === field)) return
    this.filled.push({ field, value: field.value, checked: "checked" in field && field.checked })
  }

  /** The first `count` letters are in the field, with a caret after them. Nothing: it's over. */
  type(text: string, count: number, box: Box, blink: boolean): void {
    if (this.typing?.box !== box) {
      this.typed()
      const caret = document.createElement("span")
      caret.className = "film-caret"
      this.window.append(caret)
      const found = this.elementAt(box)
      const field = (found?.closest("input, textarea") ??
        found?.querySelector("input, textarea") ??
        null) as Field | null
      if (field !== null) this.keep(field)
      this.typing = { box, field, caret }
    }
    const { field, caret } = this.typing
    const words = text.slice(0, count)
    if (field !== null && field.value !== words) {
      field.value = words
      field.scrollLeft = field.scrollWidth
    }
    const style = field === null ? null : field.ownerDocument.defaultView?.getComputedStyle(field)
    const size = Number.parseFloat(style?.fontSize ?? "16")
    const start =
      Number.parseFloat(style?.paddingLeft ?? "10") + Number.parseFloat(style?.borderLeftWidth ?? "0")
    const wide = widthOf(words, style?.font || `${size}px sans-serif`)
    const middle =
      field instanceof (field?.ownerDocument.defaultView?.HTMLTextAreaElement ?? HTMLTextAreaElement)
    const y = middle
      ? box.y + Number.parseFloat(style?.paddingTop ?? "0") + 2
      : box.y + (box.height - size * 1.2) / 2
    Object.assign(
      caret.style,
      inPixels({
        x: Math.min(box.x + box.width - 6, box.x + start + wide + 1),
        y,
        width: 2,
        height: size * 1.2,
      }),
    )
    caret.style.opacity = blink ? "0" : "1"
    if (field === null) {
      caret.dataset.words = words
    }
  }

  typed(): void {
    this.typing?.caret.remove()
    this.typing = null
  }

  /** The button goes down (1) and comes up again (0). */
  press(box: Box | null, down: number): void {
    if (box === null || down <= 0) {
      if (this.pressed !== null) this.pressed.style.scale = ""
      this.pressed = null
      return
    }
    if (this.pressed === null) {
      const found = this.elementAt(box)
      this.pressed = found?.closest<HTMLElement>("button, a, [role=button], input, label, summary") ?? null
    }
    if (this.pressed !== null) this.pressed.style.scale = String(1 - 0.05 * down)
  }

  private elementAt(box: Box): Element | null {
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    let found = this.frame?.contentDocument?.elementFromPoint(x, y) ?? null
    while (found?.shadowRoot != null) {
      const inside = found.shadowRoot.elementFromPoint(x, y)
      if (inside === null || inside === found) break
      found = inside
    }
    return found
  }

  /** The words on these lines, as they are on the page now. */
  words(lines: Box[]): Words {
    const page = this.frame?.contentDocument
    if (page == null) return { list: [], close: () => {} }
    const texts = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT)
    const range = page.createRange()
    const top = Math.min(...lines.map(({ y }) => y))
    const bottom = Math.max(...lines.map(({ y, height }) => y + height))
    // First where they all are: taking the page apart moves nothing, but measuring in between is slow.
    const found: { node: Text; words: { from: number; to: number; line: number; along: number }[] }[] = []
    for (let looked = 0; looked < 4_000 && texts.nextNode(); looked++) {
      const node = texts.currentNode as Text
      if (node.data.trim() === "") continue
      range.selectNodeContents(node)
      const all = range.getBoundingClientRect()
      if (all.height === 0 || all.bottom < top || all.top > bottom) continue
      const words = Array.from(node.data.matchAll(/\S+/g), (match) => {
        const [from, to] = [match.index, match.index + match[0].length]
        range.setStart(node, from)
        range.setEnd(node, to)
        const { x, y, width, height } = range.getBoundingClientRect()
        const middle = y + height / 2
        const line = lines.findIndex(
          (one) =>
            middle > one.y && middle < one.y + one.height && x >= one.x - 4 && x < one.x + one.width + 4,
        )
        const on = lines[line]
        // One that's broken over two lines stays as it is.
        const whole = on !== undefined && width > 1 && height < on.height * 1.8
        return { from, to, line: whole ? line : -1, along: on ? (x + width / 2 - on.x) / on.width : 0 }
      }).filter(({ line }) => line !== -1)
      if (words.length > 0) found.push({ node, words })
    }
    const list: Words["list"] = []
    const apart: { node: Text; pieces: Node[] }[] = []
    for (const { node, words } of found) {
      const pieces: Node[] = []
      let last = 0
      for (const { from, to, line, along } of words) {
        const element = page.createElement("span")
        element.textContent = node.data.slice(from, to)
        element.style.cssText = "all:unset;display:inline-block;transform-origin:50% 75%"
        pieces.push(page.createTextNode(node.data.slice(last, from)), element)
        list.push({ element, line, along })
        last = to
      }
      pieces.push(page.createTextNode(node.data.slice(last)))
      node.replaceWith(...pieces)
      apart.push({ node, pieces })
    }
    return {
      list,
      close() {
        for (const { node, pieces } of apart) {
          const [first, ...others] = pieces as ChildNode[]
          first?.replaceWith(node)
          for (const piece of others) piece.remove()
        }
      },
    }
  }
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

/** The element of that kind closest to where it was, if one is about there. A bar that stays put was `down` further. */
function nearest<T extends Element>(page: Document, place: PagePlace, down: number): T | null {
  let best: Element | null = null
  let least = 60
  for (const element of page.getElementsByTagName(place.tag)) {
    const box = element.getBoundingClientRect()
    const away =
      Math.abs(box.x - place.x) +
      Math.min(Math.abs(box.y - place.y), Math.abs(box.y + down - place.y)) +
      Math.abs(box.width - place.width) +
      Math.abs(box.height - place.height)
    if (away < least) {
      least = away
      best = element
    }
  }
  return best as T | null
}

let ruler: CanvasRenderingContext2D | null = null
function widthOf(text: string, font: string): number {
  ruler ??= document.createElement("canvas").getContext("2d")
  if (ruler === null) return text.length * 8
  ruler.font = font
  return ruler.measureText(text).width
}

function inPixels({ x, y, width, height }: Box) {
  return { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` }
}

function inTime(work: Promise<unknown>, ms: number): Promise<unknown> {
  return Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms))])
}
