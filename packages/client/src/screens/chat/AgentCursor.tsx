/**
 * The agent's cursor, drawn over its browser's picture: it glides to what the agent is about to click, presses,
 * ripples, and says what it's doing beside the agent's initial, in the agent's colour.
 *
 *   <div className="relative">
 *     <img … />
 *     <AgentCursor pointer={view.pointer} width={frame.width} height={frame.height} agent={agent} onBusy={hold} />
 *   </div>
 *
 * Fed by the computer's pointer events (protocol BrowserPointer, from use-browser-view.ts), which come just before
 * the agent acts, in the tab's own CSS pixels: so it's drawn here, over the picture, never in the page (the agent's
 * own screenshots stay as they are). Positions are kept as fractions of the picture, so it fits any size it's shown at.
 *
 * Motion, after cua's agent cursor: a gentle arc, timed by distance (Fitts: longer and smaller is slower), eased
 * out; a short comet trail; a squish on press and a ripple when it lands (two for a double click); the element it
 * acts on outlined for a moment. Keys and text show in its label, a password as dots. It fades after a while with
 * nothing to do. `onBusy(until)` says when it will have landed, so the picture can wait for it (the click's result
 * never shows before the click). With reduced motion it jumps.
 *
 * Uses:    lib/agent-hue.ts, @app/protocol (BrowserPointer), styles.css (.agent-ripple)
 * Used by: AgentBrowser.tsx
 * Built:   5.7
 */
import type { BrowserPointer } from "@app/protocol"
import { cn } from "@app/ui"
import { ArrowDownIcon, ArrowUpIcon, CornerDownLeftIcon, GlobeIcon, KeyboardIcon } from "lucide-react"
import { type CSSProperties, useEffect, useRef, useState } from "react"
import { agentHue } from "../../lib/agent-hue.ts"
import { typingMs } from "./view-player.ts"

/** How long a trail point lasts, in ms. */
const TRAIL_MS = 180
/** Nothing to do for this long: it fades out. */
const IDLE_MS = 12_000
/** How long the element it acted on stays outlined after it lands. */
const OUTLINE_MS = 900
/** How long a press squishes it. */
const PRESS_MS = 110

interface Point {
  x: number
  y: number
}

interface Ripple {
  id: number
  at: Point
  delay: number
}

export function AgentCursor({
  pointer,
  width,
  height,
  agent,
  onBusy,
  compact = false,
  className,
}: {
  pointer: { seq: number; event: BrowserPointer } | null
  /** The tab's viewport, the space the events are in. */
  width: number
  height: number
  agent: { id: string; name: string }
  /** When it will have landed (performance.now() time): hold the picture until then. */
  onBusy?: (until: number) => void
  /** Shown small (the card beside the chat): the cursor and its label drawn smaller. */
  compact?: boolean
  className?: string
}) {
  const hue = agentHue(agent.id)
  const cursor = useRef<HTMLDivElement>(null)
  const trail = useRef<SVGPolylineElement>(null)
  /** Where it is now, as a fraction of the picture. */
  const at = useRef<Point | null>(null)
  const points = useRef<{ x: number; y: number; t: number }[]>([])
  const frame = useRef<number | null>(null)
  const [shown, setShown] = useState(false)
  const [pressed, setPressed] = useState(false)
  const [ripples, setRipples] = useState<Ripple[]>([])
  const [outline, setOutline] = useState<BrowserPointer["box"] | null>(null)
  /** Its label goes to the cursor's left past the middle, so it stays on the picture's side it has room on. */
  const [flip, setFlip] = useState(false)
  const [say, setSay] = useState<{ kind: BrowserPointer["kind"]; text: string; seq: number } | null>(null)
  const latest = useRef({ width, height, onBusy })
  latest.current = { width, height, onBusy }

  // Each event: travel there (if it has a place), then do what it is.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per event; travel and place only touch refs.
  useEffect(() => {
    if (pointer === null) return
    const { event, seq } = pointer
    const { width, height, onBusy } = latest.current
    const timers: ReturnType<typeof setTimeout>[] = []
    const later = (ms: number, run: () => void) => timers.push(setTimeout(run, ms))

    setShown(true)
    // Whatever the last one left: its own timers are gone.
    setPressed(false)
    setOutline(null)
    setSay(labelOf(event, seq))
    const target =
      event.x !== undefined && event.y !== undefined
        ? { x: clamp(event.x / width), y: clamp(event.y / height) }
        : null
    if (target !== null) setFlip(target.x > 0.5)
    const from = at.current ?? (target === null ? null : { x: 0.5, y: 0.62 })
    if (target !== null && from !== null) {
      const distance = Math.hypot((target.x - from.x) * width, (target.y - from.y) * height)
      const size = event.box ? Math.max(8, Math.min(event.box.width, event.box.height)) : 24
      const duration = reducedMotion() ? 0 : travelMs(distance, size)
      onBusy?.(
        performance.now() + duration + (event.kind === "click" || event.kind === "dblclick" ? 140 : 40),
      )
      travel(from, target, duration)
      later(duration, () => {
        if (event.box) setOutline(event.box)
        if (event.kind === "click" || event.kind === "dblclick") {
          setPressed(true)
          later(PRESS_MS, () => setPressed(false))
          const twice = event.kind === "dblclick"
          setRipples((old) => [
            ...old.slice(-4),
            { id: seq * 2, at: target, delay: 0 },
            ...(twice ? [{ id: seq * 2 + 1, at: target, delay: 140 }] : []),
          ])
          later(800, () =>
            setRipples((old) => old.filter((ripple) => ripple.id !== seq * 2 && ripple.id !== seq * 2 + 1)),
          )
        }
        later(
          event.kind === "type" ? Math.max(OUTLINE_MS, typingMs(event.label ?? "") + 400) : OUTLINE_MS,
          () => setOutline((old) => (old === event.box ? null : old)),
        )
      })
    } else if (at.current === null) {
      // A key or a scroll before it has been anywhere: it waits in the middle.
      at.current = { x: 0.5, y: 0.5 }
      place(at.current)
    }
    later(IDLE_MS, () => setShown(false))
    return () => {
      for (const timer of timers) clearTimeout(timer)
    }
  }, [pointer])

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    },
    [],
  )

  /** Glides along a gentle arc, eased out, leaving a short trail. */
  function travel(from: Point, to: Point, duration: number) {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    const { width, height } = latest.current
    // The arc bends to one side, by about an eighth of the way.
    const dx = (to.x - from.x) * width
    const dy = (to.y - from.y) * height
    const bend = 0.13
    const control = {
      x: (from.x + to.x) / 2 + (-dy * bend) / width,
      y: (from.y + to.y) / 2 + (dx * bend) / height,
    }
    const start = performance.now()
    const step = (now: number) => {
      const t = duration === 0 ? 1 : Math.min(1, (now - start) / duration)
      const e = 1 - (1 - t) ** 3
      const point = {
        x: (1 - e) ** 2 * from.x + 2 * (1 - e) * e * control.x + e ** 2 * to.x,
        y: (1 - e) ** 2 * from.y + 2 * (1 - e) * e * control.y + e ** 2 * to.y,
      }
      at.current = point
      place(point)
      points.current = [...points.current.filter((each) => now - each.t < TRAIL_MS), { ...point, t: now }]
      drawTrail(now)
      if (t < 1 || points.current.length > 1) {
        frame.current = requestAnimationFrame(t < 1 ? step : fade)
      } else {
        frame.current = null
      }
    }
    // Once there, the trail catches up and goes.
    const fade = (now: number) => {
      points.current = points.current.filter((each) => now - each.t < TRAIL_MS)
      drawTrail(now)
      frame.current = points.current.length > 1 ? requestAnimationFrame(fade) : null
    }
    frame.current = requestAnimationFrame(step)
  }

  function place(point: Point) {
    const element = cursor.current
    if (element === null) return
    element.style.left = `${point.x * 100}%`
    element.style.top = `${point.y * 100}%`
  }

  function drawTrail(_now: number) {
    const line = trail.current
    if (line === null) return
    line.setAttribute("points", points.current.map((each) => `${each.x * 1000},${each.y * 1000}`).join(" "))
  }

  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0", className)}
      data-agent-cursor
    >
      {outline && (
        <span
          className="absolute animate-in rounded-md duration-150 fade-in-0"
          key={`${outline.x},${outline.y}`}
          style={{
            left: `${(outline.x / width) * 100}%`,
            top: `${(outline.y / height) * 100}%`,
            width: `${(outline.width / width) * 100}%`,
            height: `${(outline.height / height) * 100}%`,
            boxShadow: `0 0 0 2px ${hue}, 0 0 0 6px color-mix(in srgb, ${hue} 22%, transparent)`,
            background: `color-mix(in srgb, ${hue} 8%, transparent)`,
          }}
        />
      )}
      <svg
        aria-hidden="true"
        className="absolute inset-0 size-full"
        preserveAspectRatio="none"
        viewBox="0 0 1000 1000"
        style={{ opacity: shown ? 1 : 0 }}
      >
        <polyline
          fill="none"
          ref={trail}
          stroke={hue}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity={0.38}
          strokeWidth={7}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {ripples.map((ripple) => (
        <span
          className="agent-ripple absolute size-24 rounded-full"
          key={ripple.id}
          style={
            {
              left: `${ripple.at.x * 100}%`,
              top: `${ripple.at.y * 100}%`,
              borderColor: hue,
              background: `color-mix(in srgb, ${hue} 16%, transparent)`,
              animationDelay: `${ripple.delay}ms`,
            } as CSSProperties
          }
        />
      ))}
      <div
        className="absolute transition-opacity duration-500"
        ref={cursor}
        style={{ left: "50%", top: "62%", opacity: shown ? 1 : 0 }}
      >
        <div className={cn("origin-top-left", compact && "scale-[0.7]")}>
          <svg
            aria-hidden="true"
            className={cn(
              "-mt-[3px] -ml-[3px] size-[26px] drop-shadow-[0_2px_3px_rgb(0_0_0/0.35)] transition-transform duration-100",
              pressed && "scale-[0.84]",
            )}
            style={{ transformOrigin: "3px 3px" }}
            viewBox="0 0 26 26"
          >
            <path
              d="M3.5 2.8c0-.6.7-.9 1.1-.5l15.6 13.4c.5.4.2 1.2-.4 1.2h-6.3c-.4 0-.8.2-1 .5l-3.9 5.4c-.4.5-1.2.3-1.2-.4L3.5 2.8Z"
              fill={hue}
              stroke="white"
              strokeLinejoin="round"
              strokeWidth={1.7}
            />
          </svg>
          <div
            className={cn(
              "absolute top-[18px] flex max-w-64 items-center gap-1 rounded-full py-0.5 pr-2.5 pl-0.5 text-[12px] leading-5 font-medium whitespace-nowrap text-white shadow-[0_4px_14px_rgb(0_0_0/0.25)] transition-[left,right] duration-200",
              flip ? "right-[6px]" : "left-[16px]",
              compact && "max-w-52",
            )}
            style={{ background: hue }}
          >
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white/25 text-[11px] font-semibold">
              {agent.name.trim().charAt(0).toUpperCase()}
            </span>
            {say === null ? (
              <span className="truncate">{agent.name}</span>
            ) : (
              <Saying hue={hue} key={say.seq} kind={say.kind} text={say.text} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** What it's doing, beside its initial: typed text appears as it types, with a caret. */
function Saying({ kind, text }: { kind: BrowserPointer["kind"]; text: string; hue: string }) {
  const [typed, setTyped] = useState(kind === "type" && !reducedMotion() ? 0 : text.length)
  useEffect(() => {
    if (typed >= text.length) return
    const each = typingMs(text) / Math.max(1, text.length)
    const timer = setTimeout(() => setTyped((count) => Math.min(text.length, count + 1)), each)
    return () => clearTimeout(timer)
  }, [typed, text])

  const Icon =
    kind === "press"
      ? CornerDownLeftIcon
      : kind === "type"
        ? KeyboardIcon
        : kind === "go"
          ? GlobeIcon
          : kind === "scroll"
            ? text.startsWith("↑")
              ? ArrowUpIcon
              : ArrowDownIcon
            : null
  return (
    <span className="flex min-w-0 items-center gap-1 animate-in duration-150 fade-in-0 slide-in-from-left-1">
      {Icon && <Icon className="size-3.5 shrink-0 opacity-90" strokeWidth={2.25} />}
      <span className="truncate">
        {kind === "press" ? (
          <kbd className="rounded bg-white/20 px-1 font-sans">{text}</kbd>
        ) : (
          text.slice(0, typed)
        )}
      </span>
      {kind === "type" && <span className="-ml-0.5 h-3.5 w-px shrink-0 animate-pulse bg-white" />}
    </span>
  )
}

/** The words by its initial for an event. */
function labelOf(
  event: BrowserPointer,
  seq: number,
): { kind: BrowserPointer["kind"]; text: string; seq: number } {
  const label = event.label?.trim() ?? ""
  switch (event.kind) {
    case "type":
      return { kind: "type", text: label, seq }
    case "press":
      return { kind: "press", text: label || "Key", seq }
    case "scroll":
      return { kind: "scroll", text: (event.deltaY ?? 0) < 0 ? "↑" : "↓", seq }
    case "go":
      return { kind: "go", text: label.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), seq }
    default:
      return { kind: event.kind, text: label || (event.kind === "move" ? "" : "Click"), seq }
  }
}

/** Fitts: 150 + 120·log2(D/W + 1) ms, as cua times it, kept between 300 and 900. */
function travelMs(distance: number, size: number): number {
  return Math.round(Math.min(900, Math.max(300, 150 + 120 * Math.log2(distance / size + 1))))
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  )
}
