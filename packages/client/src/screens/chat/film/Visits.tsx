/**
 * A film that's over, left in the thread: small browser windows for the few websites where the agent did the most, each
 * with its real page, and the agent's cursor on what it used. The others are only sketched, with their icon.
 *
 *    ╭ (◍ nasa.gov) ──╮  ╭ (◍ mozilla.org) ╮  ╭ ◍ ─╮ ╭ ◍ ─╮
 *    │ the page       │  │ the page        │  │ ▬▬ │ │ ▬▬ │
 *    │     [Explore]➤ │  │   [Learn more]➤ │  ╰────╯ ╰────╯
 *    │                │  │                 │  ╭ ◍ ─╮
 *    ╰────────────────╯  ╰─────────────────╯  ╰────╯
 *     Clicked Explore     Clicked Learn more   3 more
 *
 * As the film ends the page on stage shrinks into its window and the tabs come down into theirs. Pointed at, all of a
 * page is seen; clicked, the film goes on from there.
 *
 * Uses:    visits.ts, FilmTabs.tsx (where the tabs were), FilmStage.tsx (where the page was), AgentCursor.tsx,
 *          SiteIcon.tsx, styles.css (.visit-*)
 * Used by: BrowserScene.tsx
 */
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { pictureUrl } from "../../../lib/picture-url.ts"
import { CursorArrow } from "../AgentCursor.tsx"
import { SiteIcon } from "../SiteIcon.tsx"
import { held, stageHeight } from "./FilmStage.tsx"
import { placeTabs, ROOF, TAB_TOP, TAB_WIDTH } from "./FilmTabs.tsx"
import type { Film } from "./timeline.ts"
import { mainOf, type Visit } from "./visits.ts"

/** Between two windows; a window's bar; the words under it; and how long after one the next sets off. */
const GAP = 12
const BAR = 26
const SAID = 24
const APART = 60
/** A sketched one: how wide, and how far from the next. */
const SMALL = 54
const NEAR = 8

interface Spot {
  visit: Visit
  small: boolean
  x: number
  y: number
  wide: number
  high: number
}

/** Where each goes: the main ones in a row, the others two high after them. */
function layout(visits: Visit[], width: number) {
  const { main, extra } = mainOf(visits, width < 480 ? 2 : 3)
  // Without a page anywhere there's only the small ones: side by side then.
  const rows = main.length === 0 ? 1 : 2
  const columns = Math.min(Math.ceil(extra.length / rows), main.length === 0 ? 8 : width < 480 ? 1 : 2)
  const side = columns === 0 ? 0 : columns * (SMALL + NEAR) - NEAR + (main.length === 0 ? 0 : GAP)
  const wide = main.length === 0 ? 0 : Math.min(230, (width - side - GAP * (main.length - 1)) / main.length)
  const high = main.length === 0 ? SMALL : Math.round(BAR + wide * 0.625)
  const smallHigh = (high - NEAR * (rows - 1)) / rows
  const start = main.length === 0 ? 0 : main.length * (wide + GAP)
  const spots: Spot[] = [
    ...main.map((visit, index) => ({ visit, small: false, x: index * (wide + GAP), y: 0, wide, high })),
    ...extra.slice(0, columns * rows).map((visit, index) => ({
      visit,
      small: true,
      x: start + Math.floor(index / rows) * (SMALL + NEAR),
      y: (index % rows) * (smallHigh + NEAR),
      wide: SMALL,
      high: smallHigh,
    })),
  ]
  return { spots, high, start, extra: extra.length }
}

export function visitsHeight(visits: Visit[], width: number): number {
  return layout(visits, width).high + SAID
}

export function Visits({
  visits,
  film,
  fromFilm,
  onOpen,
}: {
  visits: Visit[]
  film: Film
  /** It was on stage until now: they come from where its page and its tabs were. */
  fromFilm: boolean
  onOpen: (visit: Visit) => void
}) {
  const table = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  /** as they were in the film ▸ on their way ▸ there */
  const [stage, setStage] = useState<"film" | "coming" | "there">(fromFilm ? "film" : "there")

  useLayoutEffect(() => {
    const element = table.current
    if (element === null) return
    const measure = () => setWidth(element.offsetWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const ready = width > 0
  useEffect(() => {
    if (!ready || !fromFilm) return
    // Drawn once where they come from, or there'd be nothing to move.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setStage("coming"))
    })
    const over = setTimeout(() => setStage("there"), 1_500)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(over)
    }
  }, [ready, fromFilm])

  const { spots, high, start, extra } = layout(visits, width)
  const from = ready && stage === "film" ? placesInFilm(spots, film, width) : null

  return (
    <div className="relative w-full" ref={table} style={{ height: high + SAID }}>
      {ready &&
        spots.map(({ visit, small, ...spot }, index) => {
          const at = from?.[index] ?? { x: spot.x, y: spot.y, scale: 1, shown: 1, last: undefined }
          return (
            <button
              aria-label={`${visit.site}: ${visit.did}. Play from here`}
              className="visit group/visit absolute top-0 left-0 cursor-pointer text-left outline-none"
              data-stage={stage}
              key={visit.site}
              onClick={() => onOpen(visit)}
              style={
                {
                  width: spot.wide,
                  // The page that was on stage sets off first, over the others.
                  zIndex: visit.last ? 2 : 1,
                  opacity: at.shown,
                  transform: `translate(${at.x}px, ${at.y}px) scale(${at.scale})`,
                  "--wait": `${visit.last ? 0 : (index + 1) * APART}ms`,
                } as CSSProperties
              }
              title={small ? `${visit.site}: ${visit.did}` : undefined}
              type="button"
            >
              {small ? (
                <Sketch high={spot.high} visit={visit} />
              ) : (
                <Window high={spot.high} visit={visit}>
                  {fromFilm && at.last !== visit.page && <Ending film={film} visit={visit} />}
                </Window>
              )}
            </button>
          )
        })}
      {ready && extra > 0 && start > 0 && (
        <span
          className="visit-said absolute px-0.5 text-xs leading-4 text-muted-foreground"
          style={{ left: start, top: high + 6, opacity: stage === "film" ? 0 : 1 }}
        >
          {extra} more
        </span>
      )}
    </div>
  )
}

/** A small browser: the address, the page, and the cursor where it was used. */
function Window({ visit, high, children }: { visit: Visit; high: number; children: ReactNode }) {
  const { press } = visit
  // Only read: from its beginning. The cursor stays whole at the edges.
  const x = press === undefined ? 0 : Math.min(0.92, press.x + press.width / 2)
  const y = press === undefined ? 0 : Math.min(0.86, press.y + press.height / 2)
  return (
    <>
      <span className="visit-window block overflow-hidden rounded-[10px] bg-card" style={{ height: high }}>
        <span className="flex items-center px-1.5" style={{ height: BAR }}>
          <span className="flex h-[18px] min-w-0 flex-1 items-center gap-1.5 rounded-full bg-foreground/[0.07] px-1.5 [&_:is(img,svg)]:size-3">
            <SiteIcon url={visit.url} />
            <span className="min-w-0 truncate text-[11px] leading-none text-foreground/80">{visit.site}</span>
          </span>
        </span>
        <span className="relative block overflow-hidden bg-white" style={{ height: high - BAR }}>
          {/* A little closer to what was used, and all of it when it's pointed at. */}
          <span
            className="visit-page absolute inset-0"
            style={{ transformOrigin: `${percent(x)} ${percent(y)}` }}
          >
            <img
              alt=""
              className="absolute inset-x-0 top-0 w-full"
              draggable={false}
              src={pictureUrl(visit.page ?? "")}
            />
            {press !== undefined && (
              <span className="visit-cursor absolute size-0" style={{ left: percent(x), top: percent(y) }}>
                <span className="block w-[30px] origin-top-left scale-[0.62]">
                  <CursorArrow hue="var(--touch-hue)" />
                </span>
              </span>
            )}
          </span>
          {children}
        </span>
      </span>
      <span className="visit-said block truncate px-0.5 pt-1.5 text-xs leading-4 text-muted-foreground transition-colors group-hover/visit:text-foreground">
        {visit.did}
      </span>
    </>
  )
}

/** The page the film ended on, when that's another one of the same site: it goes into the one that's kept. */
function Ending({ film, visit }: { film: Film; visit: Visit }) {
  const last = film.views.at(-1)
  if (last?.picture === undefined || (last.tab !== undefined && last.tab !== visit.tab)) return null
  return (
    <img alt="" className="visit-ending absolute inset-x-0 top-0 w-full" src={pictureUrl(last.picture)} />
  )
}

/** One it was also on: its icon, and a page in soft bars. */
function Sketch({ visit, high }: { visit: Visit; high: number }) {
  return (
    <span className="visit-window flex flex-col gap-1.5 rounded-[9px] bg-card p-2" style={{ height: high }}>
      <SiteIcon url={visit.url} />
      {(high < 60 ? [90, 62] : [90, 62, 78]).map((long) => (
        <span
          className="h-1 shrink-0 rounded-full bg-foreground/10"
          key={long}
          style={{ width: `${long}%` }}
        />
      ))}
    </span>
  )
}

const percent = (part: number) => `${Math.max(0, Math.min(1, part)) * 100}%`

/** Where each was while the film was on: the page itself, or its tab. */
function placesInFilm(spots: Spot[], film: Film, width: number) {
  const row = film.rows.at(-1)
  const last = film.views.at(-1)
  const size = last ?? { width: 1280, height: 800 }
  const roof = film.rows.length > 0 ? ROOF : 0
  const whole = held([size.width / 2, size.height / 2, 0], size, width, stageHeight(width, roof), roof)
  const on = spots.find(({ visit }) => visit.last)
  const tabs = row === undefined ? null : placeTabs(row, width)
  return spots.map((spot) => {
    // Its page lies over the page; the window's bar is above it.
    const over = (left: number, top: number, across: number, shown: number) => {
      const scale = across / spot.wide
      return { x: left, y: top - (spot.small ? 0 : BAR * scale), scale, shown, last: last?.picture }
    }
    if (spot === on && !spot.small) return over(whole.left, whole.top, size.width * whole.scale, 1)
    const { tab } = spot.visit
    const there = tab !== undefined && tabs?.shown.some(({ id }) => id === tab) === true
    return over(
      there ? (tabs?.at(tab) ?? 0) : width / 2,
      TAB_TOP,
      Math.min(TAB_WIDTH, spot.wide),
      there ? 1 : 0,
    )
  })
}
