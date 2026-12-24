/**
 * What the agent touched, as small chips beside the words of a step: the very button it pressed, the very field it
 * typed in, cut out of the page (protocol BrowserTouch).
 *
 *   ◍ Searched Wikipedia for Alan Turing  [ 🔍 Alan Turing ] [ Search ]
 *
 * Point at one to see it on its page, touched again (film/). The pictures are the computer's
 * (packages/computer/src/browser/touches.ts), saved with the step. A password's field is never pictured filled in.
 *
 * Uses:    @app/protocol (BrowserTouch), film/, SiteIcon.tsx
 * Used by: browser-step.tsx; whatItDid: BrowserScene.tsx
 */
import type { BrowserTouch } from "@app/protocol"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@app/ui"
import { BookOpenTextIcon, MousePointer2Icon } from "lucide-react"
import { type CSSProperties, useMemo } from "react"
import { pictureUrl } from "../../lib/picture-url.ts"
import { FilmStage } from "./film/FilmStage.tsx"
import type { PageFiles } from "./film/page-files.ts"
import { filmOf, shortAddress } from "./film/timeline.ts"
import { SiteIcon } from "./SiteIcon.tsx"

/** How tall a chip is, in pixels; an element is shrunk to it, never blown up. */
const CHIP_HEIGHT = 24
const CHIP_MAX_WIDTH = 184
export function Touches({ touches, hue, files }: { touches: BrowserTouch[]; hue: string; files: PageFiles }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {touches.map((touch) => (
        <TouchChip files={files} hue={hue} key={touch.id} touch={touch} />
      ))}
    </span>
  )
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
function TouchChip({ touch, hue, files }: { touch: BrowserTouch; hue: string; files: PageFiles }) {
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
  // Only words, or too much to fit: its name says it better than a piece of it.
  const named = touch.kind !== "type" && (touch.look?.plain === true || width * scale > CHIP_MAX_WIDTH)
  return (
    <HoverCard openDelay={120}>
      <HoverCardTrigger asChild>
        {named ? (
          <button
            aria-label={whatItDid(touch)}
            className="touch-in inline-flex h-6 min-w-0 max-w-64 cursor-default items-center gap-1.5 rounded-full bg-accent px-2.5 text-xs text-foreground/80 outline-none transition-[box-shadow] hover:shadow-[0_0_0_1.5px_var(--touch-hue)] focus-visible:shadow-[0_0_0_1.5px_var(--touch-hue)]"
            style={{ "--touch-hue": hue } as CSSProperties}
            type="button"
          >
            <MousePointer2Icon aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{touch.text ?? touch.name ?? "Clicked"}</span>
          </button>
        ) : (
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
              src={pictureUrl(touch.kind === "type" ? (touch.after ?? picture.jpeg) : picture.jpeg)}
              style={{ width: picture.width * scale, left: -left * scale, top: -top * scale }}
            />
          </button>
        )}
      </HoverCardTrigger>
      <HoverCardContent className="w-auto overflow-hidden rounded-2xl p-0" side="top">
        <TouchFilm files={files} hue={hue} touch={touch} />
      </HoverCardContent>
    </HoverCard>
  )
}

/** It, touched again on its page, by itself. */
function TouchFilm({ touch, hue, files }: { touch: BrowserTouch; hue: string; files: PageFiles }) {
  const film = useMemo(() => {
    const { tabs: _, ...alone } = touch
    return filmOf([alone])
  }, [touch])
  return <FilmStage className="w-80" film={film} files={files} hue={hue} label={whatItDid(touch)} start={0} />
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
