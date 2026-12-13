/**
 * What the agent does in the browser, filmed like a good screen recording: one shot after another of the real page,
 * scrolling to and closing in on what it touches (TouchShot.tsx), with the same cursor all the way through.
 *
 *   ╭───────────────────────────────────────────────╮
 *   │ ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │   the whole website; close in only while something is used
 *   │ ░░░░░░░ [ 🔍 Alan Turing|        ➤ ] ░░░░░░░░ │   the element, sharp, being used
 *   │ ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │
 *   ├───────────────────────────────────────────────┤
 *   │  ◍ Searching for Alan Turing   · ━ ·  2 steps │   the words of the step, and where in the film it is
 *   ╰───────────────────────────────────────────────╯
 *
 * While the agent works it's live: one camera, going from each thing straight to the next, quicker when the agent is
 * ahead, and back out to the whole website while there's nothing new. Once it's over it can be wound back: it plays when
 * it comes into view, and any moment can be picked. The steps themselves, with their code and what went wrong, are a
 * click away ("5 steps").
 *
 * Live, a click opens the browser itself beside the chat; while it's there, only the words are left here.
 *
 * Its tabs are in a row on top (SceneTabs.tsx). Going to another, the page it was on draws back into its tab, and the
 * other's grows out of its own.
 *
 * Uses:    TouchShot.tsx, SceneTabs.tsx, Touches.tsx (whatItDid, clockOf), AgentCursor.tsx (CursorArrow, CursorBeam), SiteIcon.tsx, styles.css
 *          (.scene-*)
 * Used by: browser-step.tsx
 */
import type { BrowserTouch } from "@app/protocol"
import { cn } from "@app/ui"
import type { ToolPart } from "@app/ui/thread"
import { ChevronDownIcon, RotateCcwIcon } from "lucide-react"
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { useMedia } from "../../lib/use-media.ts"
import { CursorArrow, CursorBeam } from "./AgentCursor.tsx"
import { ChatBrowser } from "./chat-browser.ts"
import { middleOf, picturesAt, placeTabs, ROW, SceneTabs, slotVars, tabsAt } from "./SceneTabs.tsx"
import { SiteIcon } from "./SiteIcon.tsx"
import { asImage, clockOf, lineMs, movesTab, whatItDid, wordsMs } from "./Touches.tsx"
import { clockVars, type Frame, frameShot, goesOn, TouchShot } from "./TouchShot.tsx"

/** One moment of the film: something touched, and the step it was part of. */
export interface Slide {
  key: string
  part: ToolPart
  touch: BrowserTouch
}

/** More moments than this get a line to slide along, not dots. */
const MAX_DOTS = 10

export function BrowserScene({
  slides,
  parts,
  live,
  hue,
  steps,
}: {
  slides: Slide[]
  parts: ToolPart[]
  live: boolean
  hue: string
  steps: ReactNode
}) {
  const stage = useRef<HTMLDivElement>(null)
  const film = useFilm(slides, live, stage)
  const [showsSteps, setShowsSteps] = useState(false)
  const { width, height } = useSize(stage)
  const browser = useContext(ChatBrowser)
  /** Seen beside the chat already: never twice. */
  const elsewhere = live && browser?.beside === true

  const now = slides[film.index]
  if (now === undefined) return null
  const before = film.before === null ? undefined : slides[film.before]
  /** A page for a touch that has none of its own: the last one seen. */
  const pageBehind = (index: number) =>
    slides.slice(0, index).findLast(({ touch }) => touch.around)?.touch.around

  /** Another tab: one page into its tab, the next out of its own. */
  const moves = movesTab(now.touch)
  const touches = slides.map((slide) => slide.touch)
  const row = tabsAt(touches, film.index)
  const roof = row === null ? 0 : ROW
  const last = moves ? undefined : before?.touch
  const frame = width > 0 ? frameShot(now.touch, width, height, last, film.rested, roof) : null
  /** Still on the same page: one move of the camera, with nothing changing over. */
  const continues = frame?.continues === true
  /** The page it leaves is seen whole as it goes. */
  const leaving = film.rested ? "done" : continues ? undefined : "going"
  const { tabs } = now.touch
  const stageClock = clockOf(now.touch, film.pace)
  const stageVars = clockVars(now.touch, film.pace)
  /** A shot over its tab's picture, with the tab just closed still in its place. */
  const slot = (id: string | undefined, index: number) => {
    const touch = slides[index]?.touch
    if (tabs === undefined || id === undefined || touch === undefined || width === 0) return {}
    const filmed = touch.around ? touch : { ...touch, around: touch.picture ? undefined : pageBehind(index) }
    const { whole } = frameShot(filmed, width, height, undefined, false, roof)
    const place = placeTabs(tabs.list, [tabs.from, tabs.to], width)
    return slotVars(place.at(id), whole, filmed.around?.width ?? touch.picture?.width ?? 1280)
  }

  // Once the film has caught up, the words are those of what the agent is doing right now.
  const latest = parts.at(-1)
  const caughtUp = film.index === slides.length - 1 && film.acted
  const part = live && (caughtUp || elsewhere) && latest !== undefined ? latest : now.part
  const words = wordsOf(part)
  const ended = !live && caughtUp

  return (
    <div className="scene min-w-0" style={{ "--touch-hue": hue } as CSSProperties}>
      <div className="overflow-hidden rounded-2xl bg-card shadow-[0_0_0_var(--hairline)_var(--border-surface-strong),var(--shadow-card)]">
        {/* The shape of the agent's window, so a website fits it whole; and its tabs above it. */}
        <div className={cn("@container", elsewhere && "hidden")}>
          <div
            className="scene-stage relative isolate overflow-hidden"
            ref={stage}
            style={{ ...stageVars, height: `calc(${roof}px + 62.5cqw)` }}
          >
            <div className="scene-wall absolute inset-0" />
            {row !== null && width > 0 && (
              <SceneTabs
                from={tabs?.from}
                pictures={picturesAt(touches, film.index)}
                row={row}
                shown={now.touch.fresh === true ? stageClock.arrive + wordsMs(now.touch) * film.pace : 0}
                style={stageVars}
                width={width}
              />
            )}
            {before !== undefined && film.before !== null && (
              <div
                aria-hidden
                className={cn("absolute inset-0 overflow-hidden", moves ? "space-leave" : "scene-leave")}
                key={`${film.showing - 1}`}
                style={{ ...stageVars, ...slot(tabs?.from, film.before) }}
              >
                <TouchShot
                  behind={pageBehind(film.before)}
                  height={height}
                  playing={false}
                  rest={leaving}
                  roof={roof}
                  touch={before.touch}
                  width={width}
                />
              </div>
            )}
            <div
              aria-label={whatItDid(now.touch)}
              className={cn("absolute inset-0 overflow-hidden", moves ? "space-enter" : "scene-enter")}
              key={film.showing}
              role="img"
              style={{ ...stageVars, ...slot(tabs?.to, film.index) }}
            >
              {width > 0 && (
                <TouchShot
                  behind={pageBehind(film.index)}
                  height={height}
                  last={last}
                  pace={film.pace}
                  playing
                  rest={film.resting ? "going" : undefined}
                  rested={film.rested}
                  roof={roof}
                  touch={now.touch}
                  width={width}
                />
              )}
            </div>
            {frame !== null && (
              <div className="contents" style={stageVars}>
                <SceneCursor
                  acted={film.acted}
                  frame={frame}
                  height={height}
                  pace={film.pace}
                  resting={film.resting}
                  showing={film.showing}
                  touch={now.touch}
                  width={width}
                />
              </div>
            )}
            {live && browser !== null && (
              <button
                className="group/open absolute inset-0 z-20 grid cursor-pointer place-items-end justify-center pb-4 outline-none"
                onClick={browser.open}
                type="button"
              >
                <span className="rounded-full bg-card/90 px-3 py-1.5 text-ui-sm font-medium opacity-0 shadow-[var(--shadow-overlay)] backdrop-blur-md transition-opacity duration-200 group-hover/open:opacity-100 group-focus-visible/open:opacity-100">
                  Open the browser
                </span>
              </button>
            )}
          </div>
        </div>
        <div className="flex min-h-12 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-border/60 px-4 max-sm:pt-2.5">
          <SiteIcon url={now.touch.kind === "go" ? (now.touch.text ?? "") : `https://${now.touch.site}`} />
          <span aria-live="polite" className="grid min-w-0 flex-1">
            <span
              className={cn("scene-words col-start-1 row-start-1 truncate text-thread", live && "op-shimmer")}
              key={words}
            >
              {words}
            </span>
          </span>
          {now.touch.kind === "read" && !elsewhere && (
            <WordsRead key={film.showing} pace={film.pace} touch={now.touch} />
          )}
          {ended && slides.length > 1 && (
            <button
              aria-label="Play again"
              className="touch-in grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              onClick={film.replay}
              type="button"
            >
              <RotateCcwIcon className="size-3.5" />
            </button>
          )}
          {live ? (
            <LiveMark />
          ) : (
            // On a phone, a row of their own: the words keep theirs.
            <span className="flex shrink-0 justify-center max-sm:order-last max-sm:w-full max-sm:pb-2.5 max-sm:empty:hidden">
              <Moments film={film} slides={slides} />
            </span>
          )}
          <button
            aria-expanded={showsSteps}
            className="flex h-6 shrink-0 items-center gap-0.5 rounded-full px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={() => setShowsSteps(!showsSteps)}
            type="button"
          >
            {parts.length === 1 ? "1 step" : `${parts.length} steps`}
            <ChevronDownIcon
              className={cn("size-3.5 transition-transform duration-200", showsSteps && "rotate-180")}
            />
          </button>
        </div>
      </div>
      {showsSteps && <div className="touch-in min-w-0 px-1.5 pt-2">{steps}</div>}
    </div>
  )
}

interface Film {
  index: number
  /** The one it came from, going out of view. */
  before: number | null
  /** The moment has been played through. */
  acted: boolean
  /** Nothing new for a moment: the camera has gone back out to the whole website. */
  resting: boolean
  /** It was back out before this moment started. */
  rested: boolean
  /** Under 1 when it has the agent to catch up with. */
  pace: number
  /** Counts each time a moment starts, so the same one can play again. */
  showing: number
  pick(index: number): void
  replay(): void
}

/** A moment to look at what came of it, then the camera goes back out, which takes REST_MS (styles.css, --rest). */
const LOOK_MS = 450
const REST_MS = 900

/** Which moment is on stage, and when the next one's turn comes. */
function useFilm(slides: Slide[], live: boolean, stage: RefObject<HTMLElement | null>): Film {
  const still = useMedia("(prefers-reduced-motion: reduce)")
  // Joining while the agent works starts at what it does now; a finished one starts at the beginning.
  const [at, setAt] = useState<{
    index: number
    before: number | null
    showing: number
    pace: number
    rested: boolean
  }>(() => ({
    index: live || still ? Math.max(0, slides.length - 1) : 0,
    before: null,
    showing: 0,
    pace: 1,
    rested: false,
  }))
  /** The showing that was gone back out from, and when. */
  const [rest, setRest] = useState({ showing: -1, at: 0 })
  const resting = rest.showing === at.showing
  const [acted, setActed] = useState(false)
  /** Moves on by itself. Picking a moment stops it there; picking the last one joins it again. */
  const [rolling, setRolling] = useState(true)
  const [inView, setInView] = useState(live)

  useEffect(() => {
    const element = stage.current
    if (element === null) return
    const observer = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting === true), {
      threshold: 0.6,
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [stage])

  const last = slides.length - 1
  const touch = slides[at.index]?.touch
  // Set as each moment starts, so nothing changes speed half way.
  const pace = at.pace
  const clock = touch === undefined ? null : clockOf(touch, pace)
  // Live, and the agent has moved on already: seen what it does, and after it.
  const hurry = live && last - at.index >= 2
  const time = clock === null ? 0 : hurry ? Math.min(clock.all, clock.arrive + 650) : clock.all
  const started = inView || live

  /** When this moment began, so what's left of it can change while it plays. */
  const began = useRef({ showing: -1, at: 0 })
  useEffect(() => {
    if (!started || acted) return
    if (began.current.showing !== at.showing) began.current = { showing: at.showing, at: performance.now() }
    const timer = setTimeout(() => setActed(true), Math.max(0, time - (performance.now() - began.current.at)))
    return () => clearTimeout(timer)
  }, [at.showing, time, started, acted])

  // Picked, or nothing after it (yet).
  // Or what's next is somewhere else: back out first, so one never cuts into the other.
  const next = slides[at.index + 1]?.touch
  const waiting =
    acted &&
    (!rolling || at.index >= last || (touch !== undefined && next !== undefined && !goesOn(next, touch)))
  useEffect(() => {
    if (!waiting || resting) return
    const timer = setTimeout(() => setRest({ showing: at.showing, at: performance.now() }), LOOK_MS * pace)
    return () => clearTimeout(timer)
  }, [waiting, resting, at.showing, pace])

  useEffect(() => {
    if (!acted || !rolling || at.index >= last || (waiting && !resting)) return
    // A breath, with the result in view, before the next; on its way out, the camera gets there first.
    const breath = resting ? Math.max(0, rest.at + REST_MS * pace - performance.now()) : 160 * pace
    const timer = setTimeout(() => {
      setAt({
        index: at.index + 1,
        before: at.index,
        showing: at.showing + 1,
        pace: live ? paceFor(last - at.index - 1) : 1,
        rested: resting,
      })
      setActed(false)
    }, breath)
    return () => clearTimeout(timer)
  }, [acted, rolling, at, last, pace, live, resting, rest, waiting])

  // It's folded away until it's opened: then it plays from the beginning, once. Later it stays where it was left.
  const opened = useRef(false)
  const seenLive = useRef(false)
  useEffect(() => {
    if (!inView) seenLive.current = false
    else if (live) seenLive.current = true
    // Just finished, with someone watching: it isn't cut off to start over.
    if (live || !inView || seenLive.current || opened.current) return
    opened.current = true
    setActed(false)
    setRolling(true)
    setAt((now) => ({
      index: still ? now.index : 0,
      before: null,
      showing: now.showing + 1,
      pace: 1,
      rested: false,
    }))
  }, [inView, live, still])

  function show(index: number, roll: boolean) {
    setRolling(roll)
    setActed(false)
    setAt({ index, before: at.index, showing: at.showing + 1, pace: 1, rested: resting })
  }
  return {
    ...at,
    acted,
    resting,
    pick: (index) => show(index, index === last),
    replay: () => show(0, true),
  }
}

/** How quickly to play with this many moments still to come: faster and faster, to be with the agent again. */
export function paceFor(behind: number): number {
  return behind <= 1 ? 1 : Math.max(0.28, 1 / (1 + (behind - 1) * 0.35))
}

/** How big the stage is, to frame the shots by. */
function useSize(stage: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = stage.current
    if (element === null) return
    const measure = () => setSize({ width: element.offsetWidth, height: element.offsetHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [stage])
  return size
}

/** The one cursor, all the way through: it goes to each element, presses, and drifts aside to let you see. */
function SceneCursor({
  touch,
  frame,
  width,
  height,
  acted,
  resting,
  showing,
  pace,
}: {
  touch: BrowserTouch
  frame: Frame
  width: number
  height: number
  acted: boolean
  resting: boolean
  showing: number
  pace: number
}) {
  const seen = resting ? frame.seenWhole : frame.seen
  // On another tab: to that tab first, then to what's on its page.
  const { tabs } = clockOf(touch, pace)
  const [tabbed, setTabbed] = useState(0)
  const onTabs = movesTab(touch) && tabbed !== showing
  useEffect(() => {
    if (tabs === 0) return
    const timer = setTimeout(() => setTabbed(showing), tabs * 0.55)
    return () => clearTimeout(timer)
  }, [showing, tabs])
  const typed = touch.kind === "type" && seen !== null
  let x = width / 2 + 96
  let y = height / 2 + 14
  if (seen !== null) {
    // In a field, at its end: the words come in from the start of it.
    x = seen.x + (typed ? seen.width - Math.min(32, seen.width / 4) : seen.width / 2)
    y = seen.y + seen.height / 2
    if (acted) {
      x += typed ? 0 : 24
      y += typed ? seen.height / 2 + 14 : 22
    }
  }
  if (onTabs && touch.tabs !== undefined) {
    const { list, from, to } = touch.tabs
    const middle = middleOf(placeTabs(list, [from, to], width).at(to))
    x = middle.x
    y = middle.y
  }
  // Nothing to point at while it reads.
  const hidden = !onTabs && touch.kind === "read"
  // Across and down at different paces: it comes in an arc, as a hand does. Moving aside is quicker.
  const clock = {
    ...clockVars(touch, pace),
    "--move": `${(resting ? REST_MS : acted ? 420 : onTabs ? 520 : 800) * pace}ms`,
    // Already on its way through the tabs' time, or only moving aside.
    ...(acted || onTabs
      ? { "--zoom": "0ms" }
      : tabs > 0
        ? { "--zoom": `${clockOf(touch, pace).zoom - tabs * 0.55}ms` }
        : {}),
    opacity: hidden ? 0 : 1,
  }
  return (
    <span
      aria-hidden
      className="scene-cursor-x pointer-events-none absolute top-0 left-0 z-10"
      style={{ ...clock, transform: `translateX(${x}px)` } as CSSProperties}
    >
      <span className="scene-cursor-y block" style={{ transform: `translateY(${y}px)` }}>
        <span
          className={cn(
            "scene-cursor relative block origin-top-left",
            seen !== null && "scene-press",
            movesTab(touch) && "scene-press-tab",
          )}
          key={showing}
          // A small stage, a small cursor; and it grows with the zoom, as the page does.
          style={{
            ...clockVars(touch, pace),
            scale: (width < 480 ? 0.75 : 1) * (seen !== null && !resting && !onTabs ? 1.2 : 0.9),
          }}
        >
          <span className={cn("block transition-opacity duration-150", typed && !acted && "scene-to-beam")}>
            <CursorArrow hue="#17181c" />
          </span>
          {typed && !acted && (
            <span className="scene-beam absolute top-0 left-0">
              <CursorBeam />
            </span>
          )}
        </span>
      </span>
    </span>
  )
}

/** "1,204 words", counting up as the lines go by. */
function WordsRead({ touch, pace }: { touch: BrowserTouch; pace: number }) {
  const all = touch.words ?? 0
  const [read, setRead] = useState(0)
  useEffect(() => {
    const { arrive } = clockOf(touch, pace)
    const time = Math.max(1, lineMs(touch) * (touch.lines?.length ?? 1) * pace)
    const start = performance.now() + arrive
    let frame = 0
    const count = (now: number) => {
      const done = Math.min(1, Math.max(0, (now - start) / time))
      setRead(Math.round(all * done))
      if (done < 1) frame = requestAnimationFrame(count)
    }
    frame = requestAnimationFrame(count)
    return () => cancelAnimationFrame(frame)
  }, [touch, pace, all])
  return (
    <span className="touch-in shrink-0 text-xs text-muted-foreground tabular-nums">
      {read.toLocaleString()} words
    </span>
  )
}

/** It's happening now: there's nothing to wind back to until it's over. */
function LiveMark() {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span className="scene-live size-1.5 rounded-full bg-[var(--touch-hue)]" /> Live
    </span>
  )
}

/** The moments as dots, the one on stage a bar that fills as it plays. */
function Moments({ slides, film }: { slides: Slide[]; film: Film }) {
  if (slides.length < 2) return null
  if (slides.length > MAX_DOTS) {
    return (
      <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
        <input
          aria-label="Moment"
          className="scene-scrub w-24"
          max={slides.length - 1}
          min={0}
          onChange={(event) => film.pick(Number(event.target.value))}
          style={{ "--at": `${(film.index / (slides.length - 1)) * 100}%` } as CSSProperties}
          type="range"
          value={film.index}
        />
        {film.index + 1}/{slides.length}
      </span>
    )
  }
  return (
    <span className="flex shrink-0 items-center">
      {slides.map((slide, index) => {
        const now = index === film.index
        return (
          <button
            aria-current={now}
            aria-label={`Show: ${whatItDid(slide.touch)}`}
            className="group/dot grid h-6 place-items-center px-[3px] outline-none"
            key={slide.key}
            onClick={() => film.pick(index)}
            type="button"
          >
            <span
              className={cn(
                "block h-[5px] overflow-hidden rounded-full bg-foreground/20 transition-[width,background-color] duration-300 ease-[var(--ease-surface)] group-hover/dot:bg-foreground/35 group-focus-visible/dot:bg-foreground/50",
                now ? "w-5" : "w-[5px]",
                index < film.index && "bg-foreground/35",
              )}
            >
              {now && (
                <span
                  className="scene-fill block size-full rounded-full bg-[var(--touch-hue)]"
                  key={film.showing}
                  style={{ "--scene-time": `${clockOf(slide.touch, film.pace).all}ms` } as CSSProperties}
                />
              )}
            </span>
          </button>
        )
      })}
    </span>
  )
}

/** The last few elements touched, as a small fanned stack, for the line the work is folded into. */
export function BrowserPeek({ touches }: { touches: BrowserTouch[] }) {
  // The last three different ones: a field typed in and then left is one thing.
  const byName = new Map<string, BrowserTouch>()
  for (const touch of touches) {
    if (touch.picture === undefined) continue
    const name = `${touch.site} ${touch.name ?? `${touch.picture.width}x${touch.picture.height}`}`
    byName.delete(name)
    byName.set(name, touch)
  }
  const pictured = [...byName.values()].slice(-3)
  if (pictured.length === 0) return null
  return (
    <span aria-hidden className="ml-1.5 mr-0.5 flex shrink-0 items-center">
      {pictured.map((touch, index) => (
        <span
          className="touch-in -ml-2 grid h-5.5 w-10 place-items-center overflow-hidden rounded-[5px] bg-white shadow-[0_0_0_var(--hairline)_var(--border-surface-strong),0_1px_3px_rgb(0_0_0/0.12)] transition-[margin,rotate] duration-300 ease-[var(--ease-surface)] first:ml-0 group-hover/fold:ml-1 group-hover/fold:rotate-0! group-hover/row:ml-1 group-hover/row:rotate-0!"
          key={`${touch.id}-${touch.picture?.jpeg.length}`}
          style={{ rotate: `${(index - (pictured.length - 1) / 2) * 7}deg` }}
        >
          <img
            alt=""
            className={cn("size-full object-cover", touch.kind === "type" ? "object-left" : "object-center")}
            src={asImage(touch.after ?? touch.picture?.jpeg ?? "")}
          />
        </span>
      ))}
    </span>
  )
}

function wordsOf(part: ToolPart): string {
  const words = part.status === "done" ? (part.activityDone ?? part.activity) : part.activity
  return words || "Using the browser"
}
