/**
 * What the agent touched, as small chips beside the words of a step: the very button it pressed, the very field it
 * typed in, cut out of the page (protocol BrowserTouch).
 *
 *   ◍ Searched Wikipedia for Alan Turing  [ 🔍 Alan Turing ] [ Search ]
 *
 * Point at one to see it on its page, touched again (TouchShot.tsx). The pictures are the computer's
 * (packages/computer/src/browser/touches.ts), saved with the step. A password's field is never pictured filled in.
 *
 * Uses:    @app/protocol (BrowserTouch), TouchShot.tsx, SiteIcon.tsx
 * Used by: browser-step.tsx; what it says and its timing: BrowserScene.tsx, TouchShot.tsx
 */
import type { BrowserTouch } from "@app/protocol"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@app/ui"
import { BookOpenTextIcon } from "lucide-react"
import type { CSSProperties } from "react"
import { SiteIcon } from "./SiteIcon.tsx"
import { TouchShot } from "./TouchShot.tsx"
import { typingMs } from "./view-player.ts"

/** How tall a chip is, in pixels; an element is shrunk to it, never blown up. */
const CHIP_HEIGHT = 24
const CHIP_MAX_WIDTH = 184
export function Touches({ touches, hue }: { touches: BrowserTouch[]; hue: string }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {touches.map((touch) => (
        <TouchChip hue={hue} key={touch.id} touch={touch} />
      ))}
    </span>
  )
}

/**
 * When things happen in a touch, in ms: the tabs change, the page scrolls to it, the camera comes close, the cursor
 * lands, and it's all been seen. `pace` under 1 is quicker, to catch up with the agent.
 */
export interface Clock {
  tabs: number
  scroll: number
  zoom: number
  arrive: number
  all: number
}

/** It's on another tab than the touch before it. */
export function movesTab({ tabs }: BrowserTouch): boolean {
  return tabs !== undefined && tabs.from !== tabs.to
}

/** How long its words take to appear: what's typed, or the address of a new tab. Never for a tab that's open already. */
export function wordsMs(touch: BrowserTouch): number {
  return touch.kind === "type" || touch.fresh === true ? typingMs(touch.text ?? "") : 0
}

/** How long one line takes to read, and how many are read at once in the end: never a long wait. */
export function lineMs(touch: BrowserTouch): number {
  const lines = touch.lines?.length ?? 0
  return lines === 0 ? 0 : Math.min(170, 2_600 / lines)
}

export function clockOf(touch: BrowserTouch, pace = 1): Clock {
  const tabs = movesTab(touch) ? 1_400 : 0
  const way = Math.abs(touch.scroll?.[0]?.top ?? 0)
  const scroll = way === 0 ? 0 : Math.min(1_900, 850 + way / 3)
  // Another tab is seen whole for a moment first.
  // It comes close while the scrolling is still settling: one movement, not two.
  const zoom = tabs + (scroll === 0 ? (tabs > 0 ? 650 : 420) : scroll * 0.8)
  const arrive =
    touch.kind === "scroll"
      ? tabs + scroll
      : touch.kind === "go"
        ? tabs + (touch.fresh === true && tabs === 0 ? 420 : 0)
        : zoom + (touch.kind === "read" ? 950 : 980)
  const after =
    touch.kind === "type"
      ? wordsMs(touch) + 600
      : touch.kind === "go"
        ? wordsMs(touch) + 1_050
        : touch.kind === "read"
          ? lineMs(touch) * (touch.lines?.length ?? 0) + 700
          : touch.kind === "scroll"
            ? 250
            : 850
  return {
    tabs: tabs * pace,
    scroll: scroll * pace,
    zoom: zoom * pace,
    arrive: arrive * pace,
    all: (arrive + after) * pace,
  }
}

export function whatItDid(touch: BrowserTouch): string {
  const name = touch.name ?? "it"
  switch (touch.kind) {
    case "type":
      return touch.text ? `Typed “${touch.text}”` : `Typed in ${name}`
    case "press":
      return `Pressed ${touch.text ?? "a key"}`
    case "read":
      return `Read ${(touch.words ?? 0).toLocaleString()} words${touch.site === "" ? "" : ` on ${touch.site}`}`
    case "scroll":
      return (touch.scroll?.[0]?.top ?? 0) > 0 ? "Scrolled up" : "Scrolled down"
    case "go":
      return `Went to ${shortAddress(touch.text ?? "")}`
    case "dblclick":
      return `Double-clicked ${name}`
    default:
      return touch.text ? `Picked “${touch.text}”` : `Clicked ${name}`
  }
}

/** The element, small, beside the step's words. Point at it to see it touched again, on its page. */
function TouchChip({ touch, hue }: { touch: BrowserTouch; hue: string }) {
  const { picture, box } = touch
  if (picture === undefined || box === undefined) {
    return <TouchWords touch={touch} />
  }
  // The element alone, without the page around it; only as much of a big one as was pictured.
  const left = Math.max(0, box.x)
  const top = Math.max(0, box.y)
  const width = Math.min(picture.width, box.x + box.width) - left
  const height = Math.min(picture.height, box.y + box.height) - top
  const scale = Math.min(1, CHIP_HEIGHT / height)
  return (
    <HoverCard openDelay={120}>
      <HoverCardTrigger asChild>
        <button
          aria-label={whatItDid(touch)}
          className="touch-in relative block shrink-0 cursor-default overflow-hidden rounded-[6px] bg-white shadow-[0_0_0_var(--hairline)_var(--border-surface-strong),0_1px_2px_rgb(0_0_0/0.06)] outline-none transition-[box-shadow] hover:shadow-[0_0_0_1.5px_var(--touch-hue)] focus-visible:shadow-[0_0_0_1.5px_var(--touch-hue)]"
          style={
            {
              width: Math.min(CHIP_MAX_WIDTH, Math.max(16, width * scale)),
              height: Math.max(14, height * scale),
              "--touch-hue": hue,
            } as CSSProperties
          }
          type="button"
        >
          <img
            alt=""
            className="absolute max-w-none"
            src={asImage(touch.kind === "type" ? (touch.after ?? picture.jpeg) : picture.jpeg)}
            style={{ width: picture.width * scale, left: -left * scale, top: -top * scale }}
          />
        </button>
      </HoverCardTrigger>
      <HoverCardContent className="w-auto overflow-hidden rounded-2xl p-0" side="top">
        <span className="relative block h-44 w-80" style={{ "--touch-hue": hue } as CSSProperties}>
          <TouchShot playing touch={touch} width={320} height={200} />
        </span>
      </HoverCardContent>
    </HoverCard>
  )
}

/** A touch with no element to show: an address, a key, words typed wherever the page had its cursor. */
function TouchWords({ touch }: { touch: BrowserTouch }) {
  const text = touch.text ?? ""
  if (touch.kind === "press") {
    return (
      <kbd
        aria-label={whatItDid(touch)}
        className="touch-in inline-grid h-6 shrink-0 place-items-center rounded-[6px] border border-b-2 border-[var(--border-strong)] bg-card px-1.5 font-sans text-xs text-secondary-foreground"
      >
        {KEYS[text] ?? text}
      </kbd>
    )
  }
  if (touch.kind === "scroll") return null
  const address = touch.kind === "go"
  const Icon = touch.kind === "read" ? BookOpenTextIcon : null
  return (
    <span className="touch-in inline-flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-full bg-card px-2 text-xs text-secondary-foreground shadow-[0_0_0_var(--hairline)_var(--border-surface-strong),0_1px_2px_rgb(0_0_0/0.05)]">
      {address && <SiteIcon url={text} />}
      {Icon && <Icon className="size-3.5 text-muted-foreground" />}
      <span className="max-w-64 truncate">
        {address
          ? shortAddress(text)
          : touch.kind === "read"
            ? `${(touch.words ?? 0).toLocaleString()} words`
            : text}
      </span>
    </span>
  )
}

export const KEYS: Record<string, string> = {
  Enter: "↵ Enter",
  Backspace: "⌫",
  Escape: "Esc",
  Tab: "⇥ Tab",
  ArrowDown: "↓",
  ArrowUp: "↑",
  ArrowLeft: "←",
  ArrowRight: "→",
}

export function shortAddress(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")
}

export function asImage(jpeg: string): string {
  return `data:image/jpeg;base64,${jpeg}`
}
