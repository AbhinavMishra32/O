/**
 * Where the film is drawn: the agent's pages as windows over its wallpaper, one camera, one cursor, its tabs on top.
 *
 *   ╭───────────────────────────────────────────╮
 *   │        ▭   ▣   ▭                          │   FilmTabs.tsx, always there
 *   │  ╭─────────────────────────────────────╮  │
 *   │  │ the page itself            ➤        │  │   PageFrame.ts, held by the camera
 *   │  │ ▒▒▒▒▒▒▒▒▒▒▒                         │  │   what it reads, line by line (reading.ts)
 *   │  ╰─────────────────────────────────────╯  │
 *   ╰───────────────────────────────────────────╯
 *
 * Everything is worked out from the film (timeline.ts) and the time alone, so it can be wound to any moment. It draws
 * only while something moves: nothing to do, and the loop stops. Pages are opened ahead of when they're seen. Only
 * where things are and how see-through they are changes from one picture to the next, which the graphics card does.
 *
 * React draws what seldom changes (the tabs); the rest is moved by hand.
 *
 * Uses:    timeline.ts, motion.ts, PageFrame.ts, page-files.ts, reading.ts, FilmTabs.tsx,
 *          AgentCursor.tsx, styles.css (.film-*)
 * Used by: BrowserScene.tsx, Touches.tsx (one touch by itself)
 */
import { cn } from "@app/ui"
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useMedia } from "../../../lib/use-media.ts"
import { CursorArrow, CursorBeam } from "../AgentCursor.tsx"
import { FilmTabs, picturesBy, placeTabs, ROOF, TAB_TOP, TAB_WIDTH } from "./FilmTabs.tsx"
import { CAMERA, CURSOR, clamp, ease, settle, springPath } from "./motion.ts"
import { PageFrame } from "./PageFrame.ts"
import type { PageFiles } from "./page-files.ts"
import { Reading } from "./reading.ts"
import { type Film, lastBy, scrollAt, TAB_MS, type View } from "./timeline.ts"

/** How much of the stage a whole page takes: the rest is wallpaper. */
const WHOLE = 0.92
/** Pages kept open around the one that's seen. */
const AHEAD = 3
const BEHIND = 1
/** Never waits longer than this for a page: its picture goes on. */
const PATIENCE = 1_300

export interface Projector {
  time(): number
  seek(time: number): void
  play(): void
  pause(): void
}

/** What of the film is on stage: changes seldom, unlike the time. */
export interface Moment {
  scene: number
  playing: boolean
  ended: boolean
}

export function FilmStage({
  film,
  files,
  live = false,
  hue,
  start,
  projector,
  onMoment,
  onTime,
  label,
  className,
}: {
  film: Film
  files: PageFiles
  live?: boolean
  hue: string
  /** Where it begins. */
  start: number
  projector?: Ref<Projector>
  onMoment?: (moment: Moment) => void
  /** Each time it's drawn; `read`: how much of the words it has taken in, of all of them. */
  onTime?: (time: number, read: { taken: number; words: number } | null) => void
  label: string
  className?: string
}) {
  const stage = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const bokeh = useRef<HTMLDivElement>(null)
  const note = useRef<HTMLSpanElement>(null)
  const ring = useRef<HTMLSpanElement>(null)
  const cursor = useRef<HTMLSpanElement>(null)
  const arrow = useRef<HTMLSpanElement>(null)
  const beam = useRef<HTMLSpanElement>(null)
  const still = useMedia("(prefers-reduced-motion: reduce)")
  const roof = film.rows.length > 0 ? ROOF : 0
  const [width, setWidth] = useState(0)
  const [seen, setSeen] = useState({ view: -1, row: -1 })
  const [height, setHeight] = useState(0)

  /** The camera's and the cursor's ways, for this film on a stage this big. */
  const paths = useMemo(() => {
    if (width === 0) return null
    const camera = springPath(
      film.camera.map(({ at, x, y, zoom, pull }) => ({ at, to: [x, y, Math.log(zoom) * 1_000], pull })),
      film.length,
      CAMERA,
    )
    const size = film.views[0] ?? { width: 1280, height: 800 }
    const whole = held([size.width / 2, size.height / 2, 0], size, width, height, roof)
    const cursor = springPath(
      [
        { at: 0, to: [size.width * 0.62, size.height * 0.7] },
        ...film.cursor.map(({ at, x, y, tab, pull }) => {
          const row = tab === undefined ? undefined : lastBy(film.rows, at + 1)
          if (tab === undefined || row === undefined) return { at, to: [x, y], pull }
          // A tab is on the stage, not on the page: where the page would be under it.
          const left = placeTabs(row, width).at(tab) + TAB_WIDTH * 0.55
          return { at, to: [(left - whole.left) / whole.scale, (TAB_TOP + 26 - whole.top) / whole.scale] }
        }),
      ],
      film.length,
      CURSOR,
    )
    return { camera, cursor }
  }, [film, width, height, roof])

  /** All that's kept from one picture to the next. */
  const kept = useRef({
    time: start,
    playing: false,
    started: false,
    /** On the screen, or about to be: only then are its pages open. */
    near: false,
    frames: new Map<string, PageFrame>(),
    reading: null as Reading | null,
    loop: 0,
    last: 0,
    waited: 0,
    moment: "",
  }).current

  const now = useRef({ film, paths, files, live, onMoment, onTime, still, width, height, roof })
  now.current = { film, paths, files, live, onMoment, onTime, still, width, height, roof }

  useLayoutEffect(() => {
    const element = stage.current
    if (element === null) return
    const measure = () => {
      setWidth(element.offsetWidth)
      setHeight(stageHeight(element.offsetWidth, roof))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [roof])

  const run = useRef({
    /** Opens the pages around `view`, nearest first, and closes the ones further off. */
    open(view: number) {
      if (!kept.near) return
      const { film, files } = now.current
      const wanted = new Set<string>()
      const around = [view, view - 1, view + 1, view + 2, view + 3].filter(
        (index) => index >= view - BEHIND && index <= view + AHEAD,
      )
      for (const index of around) {
        const page = film.views[index]
        if (page === undefined) continue
        const name = nameOf(page)
        wanted.add(name)
        if (!kept.frames.has(name)) {
          const frame = new PageFrame(page, files)
          kept.frames.set(name, frame)
          world.current?.append(frame.window)
          // It may be on stage already, as a picture.
          void frame.settled.then(() => run.current.wake())
        }
      }
      for (const [name, frame] of kept.frames) {
        if (wanted.has(name)) continue
        if (kept.reading?.frame === frame) run.current.stopReading()
        frame.close()
        kept.frames.delete(name)
      }
    },

    shut() {
      run.current.stopReading()
      for (const frame of kept.frames.values()) frame.close()
      kept.frames.clear()
    },

    stopReading() {
      kept.reading?.close()
      kept.reading = null
    },

    wake() {
      if (kept.loop !== 0) return
      kept.last = 0
      kept.loop = requestAnimationFrame(run.current.tick)
    },

    tick(clock: number) {
      const { film, live, still } = now.current
      const passed = kept.last === 0 ? 0 : Math.min(48, clock - kept.last)
      kept.last = clock
      kept.loop = 0
      if (kept.playing) {
        const next = film.views[viewAt(film, kept.time + passed)]
        const frame = next === undefined ? undefined : kept.frames.get(nameOf(next))
        if (!live && next?.shot !== undefined && frame?.ready === false && kept.waited < PATIENCE) {
          kept.waited += passed
        } else {
          if (frame?.ready === true) kept.waited = 0
          kept.time = still ? film.length : Math.min(film.length, kept.time + passed)
        }
      }
      run.current.draw()
      const over = kept.time >= film.length
      if (over && !live) kept.playing = false
      run.current.say()
      if (kept.playing && !over) kept.loop = requestAnimationFrame(run.current.tick)
    },

    say() {
      const { film, onMoment } = now.current
      const scene = Math.max(
        0,
        film.scenes.findLastIndex(({ at }) => at <= kept.time + 1),
      )
      const ended = kept.time >= film.length
      const moment = `${scene} ${kept.playing} ${ended}`
      if (moment === kept.moment) return
      kept.moment = moment
      onMoment?.({ scene, playing: kept.playing, ended })
    },

    draw() {
      const { film, paths, width, height, roof, onTime } = now.current
      const { time } = kept
      const index = viewAt(film, time)
      const view = film.views[index]
      if (paths === null || view === undefined) return
      const row = film.rows.findLastIndex(({ at }) => at <= time)
      setSeen((was) => (was.view === index && was.row === row ? was : { view: index, row }))
      run.current.open(index)

      const look = paths.camera.at(time)
      const page = held(look, view, width, height, roof)
      const zoom = Math.exp((look[2] ?? 0) / 1_000)
      let since = time - view.at
      const before = film.views[index - 1]
      const frame = kept.frames.get(nameOf(view))
      const old = before === undefined ? undefined : kept.frames.get(nameOf(before))
      const changing = before !== undefined && old !== undefined && old !== frame
      // The same page a moment on, but not open yet: the one that's there stays until it is.
      if (changing && view.how === "cut" && old.ready && frame?.ready === false && since < PATIENCE) since = 0
      const swaps = view.how === "tab" ? TAB_MS * 1.25 : view.how === "load" ? 360 : 140
      const moving = !paths.camera.still(time) || (changing && since < swaps)
      const slot = (tab: string | undefined, size: View): Placed | null => {
        const tabs = lastBy(film.rows, time)
        if (tab === undefined || tabs === undefined) return null
        return { left: placeTabs(tabs, width).at(tab), top: TAB_TOP, scale: TAB_WIDTH / size.width }
      }

      for (const [, other] of kept.frames) {
        if (other !== frame && !(changing && other === old && since < swaps)) other.place(0, 0, 1, 0, true, 0)
      }
      if (changing && since < swaps) {
        old.show(before, scrollAt(film, view.at - 1))
        const place = held(look, before, width, height, roof)
        const away = view.how === "tab" ? slot(before.tab, before) : null
        const gone = ease(since / (swaps * 0.62))
        const at = away === null ? place : between(place, away, gone)
        old.place(at.left, at.top, at.scale, away === null ? 1 : 1 - clamp((gone - 0.85) / 0.15), true, 1)
      }
      if (frame !== undefined) {
        frame.show(view, scrollAt(film, time))
        const out = changing && view.how === "tab" ? slot(view.tab, view) : null
        const grown = settle(since - swaps * 0.2, swaps * 0.8)
        const at = out === null ? page : between(out, page, grown)
        const shown = !changing ? 1 : out === null ? ease(since / swaps) : clamp((since - swaps * 0.18) / 70)
        frame.place(at.left, at.top, at.scale, shown, moving, 2)
      }

      // Typed letter by letter, until the page that came of it is there.
      const typing = lastBy(film.typings, time)
      if (typing !== undefined && typing.at >= view.at && frame !== undefined) {
        const done = clamp((time - typing.at) / Math.max(1, typing.ms))
        frame.type(
          typing.text,
          Math.round(done * typing.text.length),
          typing.box,
          done === 1 && since % 900 > 450,
        )
      } else {
        frame?.typed()
      }

      const press = film.presses.find(({ at }) => time > at - 110 && time < at + 460)
      const pressed =
        press === undefined
          ? 0
          : time < press.at
            ? 1 - (press.at - time) / 110
            : 1 - clamp((time - press.at) / 200)
      if (frame !== undefined) {
        // Not once the page has changed under it.
        frame.press(press?.solid === true && press.at >= view.at ? (press.box ?? null) : null, pressed)
      }

      // The cursor, on the page wherever that is.
      const aim = lastBy(film.cursor, time)
      const [x = 0, y = 0] = paths.cursor.at(time)
      const cursorX = page.left + x * page.scale
      const cursorY = page.top + y * page.scale
      const read = lastBy(film.reads, time + 640)
      const reads = read !== undefined && time < read.end + 260
      const size = (width < 480 ? 0.74 : 0.95) * (1 + (zoom - 1) * 0.28) * (1 - pressed * 0.16)
      put(
        cursor.current,
        `translate(${cursorX}px, ${cursorY}px) scale(${size})`,
        aim?.hidden === true || reads ? 0 : 1,
      )
      put(arrow.current, "", aim?.beam === true ? 0 : 1)
      put(beam.current, "", aim?.beam === true ? 1 : 0)
      const spread = press === undefined || time < press.at ? 1 : (time - press.at) / 460
      put(
        ring.current,
        `translate(${cursorX}px, ${cursorY}px) scale(${0.3 + ease(spread ** 0.6) * 1.1})`,
        (1 - spread) * 0.5,
      )

      // What's far from the thing in use is a little out of focus; what it reads never is, nor anything on a small stage.
      const [aimX = 0, aimY = 0] = look
      const near = reads || width < 480 ? 0 : clamp((zoom - 1.2) / 0.6)
      if (bokeh.current !== null) {
        bokeh.current.style.visibility = near < 0.02 ? "hidden" : "visible"
        const middleX = Math.max(width * 0.3, Math.min(width * 0.7, page.left + aimX * page.scale))
        const middleY = Math.max(height * 0.35, Math.min(height * 0.7, page.top + aimY * page.scale))
        bokeh.current.style.setProperty("--x", `${Math.round(middleX / 3) * 3}px`)
        bokeh.current.style.setProperty("--y", `${Math.round(middleY / 3) * 3}px`)
        bokeh.current.style.setProperty("--blur", `${(Math.round(near * 8) / 8) * 2.2}px`)
      }
      // A page that's close fades away towards the tabs.
      const back = clamp((zoom - 1) / 0.45)
      if (world.current !== null && roof > 0) {
        world.current.classList.toggle("film-world-under", back > 0.02)
        world.current.style.setProperty("--fade", `${Math.round(roof * (1 - back * 0.62))}px`)
      }
      // The tabs draw back as it goes in, and come forward again as it comes out.
      put(bar.current, `translateY(${-3 * back}px) scale(${1 - back * 0.52})`, 1 - back * 0.62)

      run.current.note(film, time, page, view)
      onTime?.(time, run.current.read(read, reads, time, frame))
    },

    /** An address typed in a new tab, or a key pressed. */
    note(film: Film, time: number, page: Placed, view: View) {
      const element = note.current
      if (element === null) return
      const said = lastBy(film.notes, time)
      if (said === undefined || time > said.end) {
        element.style.visibility = "hidden"
        return
      }
      const typed =
        said.ms === 0
          ? said.text
          : said.text.slice(0, Math.round(clamp((time - said.at - 80) / said.ms) * said.text.length))
      if (element.textContent !== typed) element.textContent = typed
      element.dataset.kind = said.kind
      const come = ease((time - said.at) / 220) * (1 - ease((time - said.end + 200) / 200))
      const { width, height } = now.current
      const x = said.kind === "address" ? page.left + (view.width / 2) * page.scale : width / 2
      const y = said.kind === "address" ? page.top + view.height * 0.42 * page.scale : height - 44
      element.style.visibility = "visible"
      put(
        element,
        `translate(${x}px, ${y + (1 - come) * 8}px) translate(-50%, -50%) scale(${0.96 + come * 0.04})`,
        come,
      )
    },

    /** The lines it reads light up, one after another. */
    read(
      read: Film["reads"][number] | undefined,
      reads: boolean,
      time: number,
      frame: PageFrame | undefined,
    ) {
      if (read === undefined || !reads) {
        run.current.stopReading()
        return null
      }
      if (kept.reading?.read !== read || kept.reading.frame !== frame) run.current.stopReading()
      if (kept.reading === null && time >= read.at - 60 && frame !== undefined) {
        kept.reading = new Reading(read, frame)
      }
      return { taken: kept.reading?.draw(time) ?? 0, words: read.words }
    },
  })

  // The film has grown, or the stage has: draw it again, and go on if it was only waiting.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what it's drawn from.
  useEffect(() => {
    if (kept.time > film.length) kept.time = film.length
    for (const [tab, picture] of picturesBy(film, film.views.length, new Map())) files.tabs.set(tab, picture)
    run.current.wake()
  }, [paths, film, live])

  // It plays once it's in view; live, right away.
  useEffect(() => {
    const element = stage.current
    if (element === null) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting !== true || kept.started) return
        kept.started = true
        kept.playing = true
        run.current.wake()
      },
      { threshold: 0.5 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [kept])

  // A long chat has many films: the pages of one that's out of sight are closed.
  useEffect(() => {
    const element = stage.current
    if (element === null) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        kept.near = entry?.isIntersecting === true
        if (kept.near) run.current.wake()
        else run.current.shut()
      },
      { rootMargin: "240px" },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [kept])

  useEffect(
    () => () => {
      cancelAnimationFrame(kept.loop)
      kept.loop = 0
      run.current.shut()
    },
    [kept],
  )

  useImperativeHandle(projector, () => ({
    time: () => kept.time,
    seek(time) {
      kept.started = true
      kept.playing = false
      kept.time = clamp(time, 0, now.current.film.length)
      run.current.wake()
    },
    play() {
      kept.started = true
      if (kept.time >= now.current.film.length) kept.time = 0
      kept.playing = true
      run.current.wake()
    },
    pause() {
      kept.playing = false
      run.current.wake()
    },
  }))

  const row = film.rows[seen.row]
  return (
    <div
      aria-label={label}
      className={cn("film-stage relative isolate w-full overflow-hidden", className)}
      ref={stage}
      role="img"
      style={
        {
          height: width === 0 ? undefined : height,
          "--roof": `${roof}px`,
          "--touch-hue": hue,
        } as React.CSSProperties
      }
    >
      <div className="film-wall absolute inset-0" />
      <div className="film-world absolute inset-0" ref={world} />
      <div className="film-bokeh" ref={bokeh}>
        <span />
      </div>
      {row !== undefined && (
        <FilmTabs bar={bar} pictures={picturesBy(film, seen.view, files.tabs)} row={row} width={width} />
      )}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
        <span className="film-ring" ref={ring} />
        <span className="film-cursor" ref={cursor}>
          <span className="block" ref={arrow}>
            <CursorArrow hue="#17181c" />
          </span>
          <span className="absolute top-0 left-0" ref={beam}>
            <CursorBeam />
          </span>
        </span>
        <span className="film-note" ref={note} />
      </div>
    </div>
  )
}

/** All of it is in view, with the words around it: on a low window, more wallpaper beside the page. */
export function stageHeight(width: number, roof: number): number {
  return Math.min(roof + width * 0.625, Math.max(240, Math.round(window.innerHeight * 0.55)))
}

/** Where a page is on the stage, and how big. */
interface Placed {
  left: number
  top: number
  scale: number
}

/** Where a page is on the stage when the camera looks there: whole it's a window, close it goes out past the edges. */
export function held(
  [x = 0, y = 0, zoom = 0]: number[],
  page: { width: number; height: number },
  width: number,
  height: number,
  roof: number,
): Placed {
  const room = height - roof
  const whole = Math.min(width / page.width, room / page.height) * WHOLE
  const scale = whole * Math.exp(zoom / 1_000)
  const side = (width - page.width * whole) / 2
  const over = room - page.height * whole
  const above = over * (roof > 0 ? 0.25 : 0.5)
  /** Close, the page goes right up to the edges: no strip of wallpaper beside it. */
  const rim = 1 - clamp((Math.exp(zoom / 1_000) - 1) / 0.45)
  return {
    scale,
    left: along(width / 2 - x * scale, page.width * scale, width, side, side, rim),
    top: roof + along(room / 2 - y * scale, page.height * scale, room, above, over - above, rim),
  }
}

/**
 * Where a page starts along one side of the stage: where it's wanted, but with no more wallpaper before and after it
 * than `rim` of what there is when it's seen whole. One that doesn't fill the stage stays in its place in it.
 */
function along(
  wanted: number,
  page: number,
  room: number,
  before: number,
  after: number,
  rim: number,
): number {
  if (page + (before + after) * rim <= room) return ((room - page) * before) / Math.max(1, before + after)
  return Math.max(room - after * rim - page, Math.min(before * rim, wanted))
}

function between(from: Placed, to: Placed, done: number): Placed {
  return {
    left: from.left + (to.left - from.left) * done,
    top: from.top + (to.top - from.top) * done,
    scale: from.scale * (to.scale / from.scale) ** done,
  }
}

function viewAt(film: Film, time: number): number {
  return Math.max(
    0,
    film.views.findLastIndex(({ at }) => at <= time),
  )
}

/** The same page twice is one window, whatever is typed in it. */
function nameOf(view: View): string {
  if (view.shot !== undefined) return `${view.shot.html} ${view.tab ?? ""}`
  if (view.picture !== undefined) return `${view.picture.length} ${view.picture.slice(-48)} ${view.tab ?? ""}`
  return `new ${view.tab ?? ""}`
}

function put(element: HTMLElement | null, transform: string, opacity: number): void {
  if (element === null) return
  if (transform !== "") element.style.transform = transform
  element.style.opacity = String(opacity)
}
