/**
 * The film of what the agent did in its browser, written out in full before it plays: when each page is seen, where the
 * camera looks, where the cursor goes, what's typed, scrolled and read. All of it by time, in ms, so any moment can be
 * drawn straight away (FilmStage.tsx), backwards too.
 *
 *   touches ──▶ filmOf() ──▶  views     ▕ page A ▕ page A, after ▕ page B …
 *                             camera    ▕ whole  ▕ close on "Search" ▕ whole …
 *                             cursor    ▕ → Search, press ▕ …
 *
 * It's cut like a screen recording made with care: a page is first seen whole, the camera goes in to what's used, straight on to
 * the next thing on the same page, and back out before anything else.
 *
 * Live, a touch is shown the moment it comes, from wherever the camera and the cursor are (motion.ts). An agent does a
 * whole job in seconds, though: so each gets a turn, long enough to see what it was (turnOf), and the further behind the
 * film is, the shorter. What was still to be shown of the one before is dropped; what came of it is there. `came` says
 * where the film was as each one came. What has been seen doesn't change. The quicker the agent, the wider the camera
 * stays, sweeping over what it does; as it slows down, it goes in close again.
 *
 * What it reads has no speed of its own either: while the agent stays with a page its lines are gone along at ease, slower
 * and slower, and the moment it goes on (`left`, or the next touch) the rest is raced through.
 *
 * Places are in the agent's own window (1280 × 800), wherever the page is drawn.
 *
 * Uses:    @app/protocol (BrowserTouch, PageShot)
 * Used by: FilmStage.tsx, BrowserScene.tsx
 */
import type { BrowserTab, BrowserTouch, PageShot } from "@app/protocol"

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Where the camera looks: a place in the window, and how close. 1 is the whole window. */
export interface Look {
  x: number
  y: number
  zoom: number
}

/** A page as it's seen from a moment on. */
export interface View {
  at: number
  /** cut: at once. load: the page comes in. tab: out of its tab, as the one before goes into its own. */
  how: "cut" | "load" | "tab"
  tab: string | undefined
  width: number
  height: number
  /** The page itself; without it, a picture of it; without either, a new tab with nothing in it yet. */
  shot?: PageShot
  picture?: string
  /** A piece of the picture that has changed: how the element looks now. */
  patch?: { jpeg: string; box: Box }
}

export interface Row {
  list: BrowserTab[]
  on: string
}

/** Lines being read. `pace` is how far it is, in lines, at some moments; in between it goes evenly. */
export interface Read {
  /** The camera sets off; the first line; and when it's over. */
  start: number
  at: number
  end: number
  pace: { at: number; line: number }[]
  lines: Box[]
  words: number
}

export interface Film {
  length: number
  /** One for each touch. */
  scenes: { at: number; end: number }[]
  views: View[]
  camera: (Look & { at: number; pull?: number })[]
  /** On the page, or on a tab. */
  cursor: {
    at: number
    x: number
    y: number
    tab?: string
    hidden?: boolean
    beam?: boolean
    pull?: number
  }[]
  presses: { at: number; box?: Box; solid?: boolean }[]
  scrolls: { at: number; ms: number; from: number; to: number }[]
  typings: { at: number; ms: number; text: string; box: Box }[]
  reads: Read[]
  /** A key pressed, or an address typed in a new tab. */
  notes: { at: number; end: number; ms: number; kind: "key" | "address"; text: string }[]
  rows: (Row & { at: number })[]
}

const WINDOW = { width: 1280, height: 800 }
/** How long a page is looked at whole before the camera goes in, and what came of a touch before it goes on. */
const SEE = 420
const LOOK = 520
/** The camera's way out, and in with the cursor. */
const OUT = 720
const IN = 820
const TAB_PRESS = 460
export const TAB_MS = 720
const CLOSEST = 2.4
/** Two things further apart than this on a page: a little way back out, to see the way between them. */
const FAR = 420

/** When a touch came, and what came of it, in the film's own time. */
export interface Came {
  at: number
  after?: number
  /** The agent went on: to its next step, or to its answer. */
  left?: number
}

/** Live: how long a touch is shown at the least, before the next one, in ms. */
function turnOf({ kind, tabs }: BrowserTouch): number {
  const own = kind === "read" ? ARRIVED : kind === "type" ? 1_350 : 950
  return own + (tabs !== undefined && tabs.from !== tabs.to ? 350 : 0)
}

/** The page something came to, live: seen for at least this long. */
const ARRIVED = 700

export function filmOf(touches: BrowserTouch[], came?: Came[]): Film {
  const live = came !== undefined
  const film: Film = {
    length: 0,
    scenes: [],
    views: [],
    camera: [],
    cursor: [],
    presses: [],
    scrolls: [],
    typings: [],
    reads: [],
    notes: [],
    rows: rowsBefore(touches),
  }
  let time = 0
  /** Live, there's no time to take a page in first. */
  const look0 = live ? 0 : SEE
  /** The camera is close, on this. */
  let close: Look | null = null
  let tab: string | undefined = film.rows[0]?.on
  let size = WINDOW
  let seen: PageShot | undefined

  const whole = (at: number) => {
    film.camera.push({ at, x: size.width / 2, y: size.height / 2, zoom: 1 })
    close = null
  }
  const see = (view: Omit<View, "tab" | "width" | "height"> & { width?: number; height?: number }) => {
    size = { width: view.width ?? WINDOW.width, height: view.height ?? WINDOW.height }
    film.views.push({ ...view, ...size, tab })
    if (view.shot !== undefined) {
      film.scrolls.push({ at: view.at, ms: 0, from: view.shot.scroll.y, to: view.shot.scroll.y })
    }
    seen = view.shot
  }
  const scrollTo = (at: number, from: number, to: number): number => {
    const way = Math.abs(to - from)
    if (way < 4) return 0
    const ms = Math.min(1_700, 480 + way * 0.55)
    film.scrolls.push({ at, ms, from, to })
    return ms
  }

  /** Live: how quick the agent is, from 0 (at its ease) to 1 (one thing right after another). */
  let hurry = 0
  /** What was still to come after `at` won't: only what came of the last touch is there straight away. */
  const drop = (at: number) => {
    const view = film.views.findLast((one) => one.at > at)
    const { shot } = view ?? {}
    for (const list of [
      film.views,
      film.camera,
      film.cursor,
      film.presses,
      film.scrolls,
      film.typings,
      film.reads,
      film.notes,
      film.rows,
    ] as { at: number }[][]) {
      while ((list.at(-1)?.at ?? 0) > at) list.pop()
    }
    for (const read of film.reads) read.end = Math.min(read.end, at + 240)
    for (const note of film.notes) note.end = Math.min(note.end, at + 160)
    const last = film.scenes.at(-1)
    if (last !== undefined) last.end = Math.min(last.end, at)
    if (view !== undefined) {
      const before = film.views.at(-1)
      film.views.push({ ...view, at, how: samePage(shot, before?.shot) ? "cut" : "load" })
      if (shot !== undefined) film.scrolls.push({ at, ms: 0, from: shot.scroll.y, to: shot.scroll.y })
    }
    const look = film.camera.at(-1)
    close = look !== undefined && look.zoom > 1 ? look : null
  }

  touches.forEach((touch, index) => {
    const box = boxOf(touch)
    let began = came?.[index]?.at ?? 0
    const last = touches[index - 1]
    if (live && last !== undefined) {
      const gap = began - (came[index - 1]?.at ?? 0)
      const shown = film.scenes.at(-1)?.at ?? 0
      const behind = shown + turnOf(last) - began
      const pace = behind < 1_500 ? 1 : behind < 3_500 ? 0.75 : 0.55
      const arrived = last.then === undefined ? undefined : came[index - 1]?.after
      const read =
        last.kind === "read" ? finishRead(Math.min(began, came[index - 1]?.left ?? began), pace) : null
      began = Math.max(
        began,
        read ?? shown + turnOf(last) * pace,
        arrived === undefined ? 0 : Math.max(shown, arrived) + ARRIVED * pace,
      )
      hurry = hurry * 0.4 + Math.min(1, Math.max(0, (1_700 - gap) / 1_300)) * 0.6
      drop(began)
    }
    const moves = movesTab(touch)
    let at = live ? began : Math.max(time, began)
    if (live) {
      // Straight there; only another page is seen whole first.
      if (close !== null && (moves || touch.kind === "go")) whole(at)
    } else if (close !== null) {
      const straightOn = !moves && box !== null && touch.kind !== "read" && samePage(touch.shot, seen)
      // What it did last is looked at, then the camera goes out: also when nothing came for a while.
      if (!straightOn || at > time + LOOK) {
        whole(time + LOOK)
        if (!straightOn) at = Math.max(at, time + LOOK + OUT)
      }
    } else if (index > 0) {
      at = Math.max(at, time + 140)
    }
    const scene = { at, end: at }
    film.scenes.push(scene)

    if (touch.tabs !== undefined) {
      film.rows.push({
        at,
        list: touch.tabs.list.filter(({ state }) => state !== "closed"),
        on: tab ?? touch.tabs.from,
      })
    }
    if (moves && touch.tabs !== undefined) {
      const { to } = touch.tabs
      film.cursor.push({ at, x: 0, y: 0, tab: to })
      const press = live ? 200 : TAB_PRESS
      film.presses.push({ at: at + press })
      const row = film.rows.at(-1)
      if (row !== undefined) film.rows.push({ ...row, at: at + press, on: to })
      tab = to
      at += press + 60
    } else if (touch.tabs !== undefined) {
      tab = touch.tabs.to
    }
    const how = moves ? "tab" : "cut"

    if (touch.kind === "go") {
      const text = shortAddress(touch.text ?? "")
      if (moves || film.views.length === 0) {
        see({ at, how })
        whole(at)
        at += moves ? (live ? TAB_MS * 0.6 : TAB_MS) : 200
      }
      if (touch.fresh === true) {
        const ms = typingTime(text)
        film.notes.push({ at, end: at + ms + 260, ms, kind: "address", text })
        at += ms + 200
      }
      if (hasPage(touch, "then")) {
        // Live, not before it was there.
        at = Math.max(at, came?.[index]?.after ?? 0)
        see({ ...pageOf(touch, "then"), at, how: "load" })
      }
      film.cursor.push({ at: at + 100, x: size.width * 0.62, y: size.height * 0.6 })
      at += 1_000
    } else {
      const before = seen
      const next = pageOf(touch, "shot")
      const wasAt = live ? scrollAt(film, at) : before?.scroll.y
      if (hasPage(touch, "shot")) {
        see({
          ...next,
          at,
          how: moves || samePage(next.shot, before) || film.views.length === 0 ? how : "load",
        })
      }
      if (film.camera.length === 0 || moves) whole(at)
      if (moves) at += live ? TAB_MS * 0.6 : TAB_MS
      const from = !samePage(next.shot, before) ? undefined : wasAt
      if (next.shot !== undefined && from !== undefined && touch.kind !== "scroll") {
        at += scrollTo(at + 80, from, next.shot.scroll.y) * 0.85
      }

      if (touch.kind === "scroll") {
        const start = next.shot?.scroll.y
        const end = touch.then?.scroll.y
        if (start !== undefined && end !== undefined) at += scrollTo(at + 60, start, end)
        else if (touch.shot === undefined) at += 700
        if (touch.then !== undefined) see({ ...pageOf(touch, "then"), at: at + 60, how: "cut" })
        at += 420
      } else if (touch.kind === "read") {
        at = read(touch, at + (close === null ? look0 : 0))
      } else if (box !== null) {
        at = use(touch, box, at + (close === null ? look0 : live ? 0 : 60), came?.[index]?.after)
      } else {
        // A key, or words typed wherever the page has its cursor.
        const ms = touch.kind === "type" ? typingTime(touch.text ?? "") : 0
        film.notes.push({ at: at + 200, end: at + ms + 1_000, ms, kind: "key", text: touch.text ?? "" })
        at += ms + 700
        if (hasPage(touch, "then")) see({ ...pageOf(touch, "then"), at, how: "load" })
        at += 400
      }
    }
    scene.end = at
    time = at
  })

  /** The camera goes in to an element with the cursor, which presses it or types in it; then what came of it. */
  function use(touch: BrowserTouch, box: Box, start: number, then?: number): number {
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const nearest = Math.max(
      1.35,
      Math.min(CLOSEST, (size.width * 0.46) / box.width, (size.height * 0.3) / box.height),
    )
    // In a hurry it stays back, and sweeps along instead of going in and out.
    const zoom = 1 + (nearest - 1) * (1 - hurry * 0.62)
    const pull = 1 + hurry * 1.5
    const last: Look | null = close
    if (last !== null && Math.hypot(last.x - x, last.y - y) > FAR && !live) {
      film.camera.push({
        at: start,
        x: (last.x + x) / 2,
        y: (last.y + y) / 2,
        zoom: Math.min(last.zoom, zoom) * 0.7,
      })
      film.camera.push({ at: start + 260, x, y, zoom })
    } else {
      film.camera.push({ at: start, x, y, zoom, pull: 1 + hurry * 0.3 })
    }
    close = { x, y, zoom }
    const types = touch.kind === "type"
    const inside = types ? box.x + Math.min(box.width - 12, Math.max(24, box.width * 0.6)) : x
    film.cursor.push({
      at: start + (live ? 0 : 40),
      x: inside,
      y: y + (types ? 0 : Math.min(6, box.height / 5)),
      pull,
    })
    let at = start + (live ? 560 - hurry * 240 : IN)
    film.presses.push({ at, box, solid: touch.look?.plain === false && !types })
    if (touch.kind === "dblclick") film.presses.push({ at: at + 170, box, solid: false })
    if (types) {
      film.cursor.push({ at, x: inside, y, beam: true })
      const text = touch.text ?? ""
      const ms = typingTime(text)
      film.typings.push({ at: at + 180, ms, text, box })
      at += 180 + ms + 160
    } else {
      at += 150
    }
    if (touch.then !== undefined) {
      if (then !== undefined) at = Math.max(at, then)
      const stays = samePage(touch.then, touch.shot)
      see({ ...pageOf(touch, "then"), at, how: stays ? "cut" : "load" })
      if (!stays) {
        whole(at)
        at += 500
      }
    } else if (touch.after !== undefined && touch.picture !== undefined && touch.box !== undefined) {
      const { shot: _, ...page } = pageOf(touch, "shot")
      const { width, height } = touch.picture
      const patch = {
        jpeg: touch.after,
        box: { x: touch.around?.x ?? 0, y: touch.around?.y ?? 0, width, height },
      }
      if (page.picture !== undefined) see({ ...page, patch, at, how: "cut" })
    }
    // Out of the way, to let it be seen.
    film.cursor.push({ at: at + 120, x: x + (types ? box.width / 2 + 16 : 30), y: y + box.height / 2 + 22 })
    return at + 480
  }

  /** The camera goes in to the words and down with them, line after line. */
  function read(touch: BrowserTouch, start: number): number {
    const lines = touch.lines ?? []
    const [first] = lines
    if (first === undefined) return start + 900
    const left = Math.min(...lines.map((line) => line.x))
    const right = Math.max(...lines.map((line) => line.x + line.width))
    const zoom = Math.max(1.2, Math.min(1.9, (size.width * 0.74) / Math.max(200, right - left)))
    const x = (left + right) / 2 + (size.width * 0.05) / zoom
    film.cursor.push({ at: start, x: size.width * 0.8, y: size.height * 0.8, hidden: true })
    film.camera.push({ at: start, x, y: first.y + first.height * 3, zoom })
    const each = Math.min(420, 7_000 / lines.length) * (live ? 1 - hurry * 0.6 : 1)
    const at = start + 640
    const pace = [{ at, line: 0 }]
    let on = at
    lines.forEach(({ y }, index) => {
      if (index > 0) film.camera.push({ at: on, x, y: y + first.height * 2, zoom })
      // Live, slower the longer it stays.
      on += live ? each * (0.6 + (0.9 * index) / lines.length) : each
      pace.push({ at: on, line: index + 1 })
    })
    close = { x, y: lines.at(-1)?.y ?? first.y, zoom }
    const end = on + 420
    film.reads.push({ start, at, end, pace, lines, words: touch.words ?? 0 })
    return end
  }

  /** The agent went on at `left`: what it hadn't read by then is raced through. Says when that's done. */
  function finishRead(left: number, hurried: number): number | null {
    const read = film.reads.at(-1)
    const shown = film.scenes.at(-1)?.at ?? 0
    if (read === undefined || read.start < shown) return null
    // The camera is on its way at least; what has been seen stays as it was.
    const from = Math.max(left, Math.min(read.at, read.start + 260))
    const done = lineAt(read, from)
    const rest = read.lines.length - done
    if (rest <= 0) return from
    const ms = Math.min(
      timeOf(read, read.lines.length) - from,
      Math.max(140, Math.min(420, rest * 18)) * hurried,
    )
    read.at = Math.min(read.at, from)
    read.pace = [
      ...read.pace.filter(({ at }) => at < from),
      { at: from, line: done },
      { at: from + ms, line: read.lines.length },
    ]
    read.end = from + ms + 200
    const look = film.camera.findLast(({ at }) => at <= from)
    while ((film.camera.at(-1)?.at ?? 0) > from) film.camera.pop()
    if (look !== undefined) {
      for (let index = Math.ceil(done); index < read.lines.length; index++) {
        const line = read.lines[index]
        if (line === undefined) continue
        film.camera.push({ ...look, at: timeOf(read, index), y: line.y + line.height * 2, pull: 1.6 })
      }
    }
    return from + ms + 60
  }

  // It has gone on from the last thing too: to its answer, or a step that hasn't touched anything yet.
  const left = came?.at(touches.length - 1)?.left
  if (left !== undefined && touches.at(-1)?.kind === "read" && finishRead(left, 1) !== null) {
    time = Math.max(left, film.reads.at(-1)?.end ?? 0)
    const scene = film.scenes.at(-1)
    if (scene !== undefined) scene.end = time
  }

  // Nothing more, for now: back out to the whole window.
  film.length = time
  if (close !== null) {
    whole(time + LOOK)
    film.length = time + LOOK + OUT + 300
  }
  return film
}

/** How far the reading is at a moment, in lines. */
export function lineAt({ pace }: Read, time: number): number {
  const next = pace.findIndex(({ at }) => at > time)
  if (next === 0) return 0
  const to = pace[next]
  const from = pace[next - 1]
  if (to === undefined || from === undefined) return pace.at(-1)?.line ?? 0
  return from.line + ((to.line - from.line) * (time - from.at)) / (to.at - from.at)
}

/** When the reading gets that far. */
export function timeOf({ pace }: Read, line: number): number {
  const next = pace.findIndex((one) => one.line >= line)
  const to = pace[next] ?? pace.at(-1)
  const from = pace[next - 1]
  if (to === undefined) return 0
  if (from === undefined || to.line <= from.line) return to.at
  return from.at + ((to.at - from.at) * (line - from.line)) / (to.line - from.line)
}

/** The last thing that began by then. */
export function lastBy<T extends { at: number }>(list: T[], time: number): T | undefined {
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((list[middle]?.at ?? 0) <= time) low = middle + 1
    else high = middle
  }
  return list[low - 1]
}

/** How far the page is scrolled at a moment. */
export function scrollAt(film: Film, time: number): number {
  const move = lastBy(film.scrolls, time)
  if (move === undefined) return 0
  const done = move.ms === 0 ? 1 : Math.min(1, (time - move.at) / move.ms)
  // As a hand on a trackpad does: quick to start, slow to stop.
  const eased = done < 0.5 ? 4 * done ** 3 : 1 - (-2 * done + 2) ** 3 / 2
  return move.from + (move.to - move.from) * eased
}

/** The tabs before the first touch that says there are more: only the ones that weren't opened then. */
function rowsBefore(touches: BrowserTouch[]): Film["rows"] {
  const first = touches.find(({ tabs }) => (tabs?.list.length ?? 0) > 1)?.tabs
  if (first === undefined) return []
  return [{ at: 0, list: first.list.filter(({ state }) => state !== "opened"), on: first.from }]
}

/** It's on another tab than the touch before it. */
export function movesTab({ tabs }: BrowserTouch): boolean {
  return tabs !== undefined && tabs.from !== tabs.to
}

/** The same page, whatever has changed on it. */
function samePage(one: PageShot | undefined, other: PageShot | undefined): boolean {
  return one !== undefined && other !== undefined && withoutHash(one.url) === withoutHash(other.url)
}

function withoutHash(url: string): string {
  return url.split("#")[0] ?? url
}

/** Where the element is in the window. */
function boxOf({ at, box, around, picture }: BrowserTouch): Box | null {
  if (at !== undefined) return at
  if (box === undefined || picture === undefined) return null
  return { ...box, x: (around?.x ?? 0) + box.x, y: (around?.y ?? 0) + box.y }
}

function hasPage(touch: BrowserTouch, which: "shot" | "then"): boolean {
  return touch[which] !== undefined || touch.around !== undefined
}

function pageOf(touch: BrowserTouch, which: "shot" | "then") {
  const shot = touch[which]
  const { around } = touch
  return {
    ...(shot === undefined ? {} : { shot }),
    ...(around === undefined ? {} : { picture: around.jpeg }),
    ...((shot ?? around) ? { width: (shot ?? around)?.width, height: (shot ?? around)?.height } : {}),
  }
}

/** Quick, but letter by letter; a long text hurries. */
export function typingTime(text: string): number {
  return Math.min(1_900, text.length * 62)
}

export function shortAddress(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")
}
