/**
 * What the agent does in the browser, as a film in the thread: its real pages, drawn again and gone through the way it
 * went through them (film/).
 *
 *   ╭───────────────────────────────────────────────╮
 *   │              ▭   ▣   ▭                        │   its tabs
 *   │   ╭───────────────────────────────────────╮   │
 *   │   │  [ 🔍 Alan Turing|        ➤ ]         │   │   the page: whole, and close while something is used
 *   │   ╰───────────────────────────────────────╯   │
 *   ├───────────────────────────────────────────────┤
 *   │  ◍ Searching for Alan Turing      ▶ ━━━●───── │   the words of the step, and where in the film it is
 *   ╰───────────────────────────────────────────────╯
 *
 * An answer has one film, from the first thing done in the browser to the last. While the agent works it's live: whatever
 * it does is there at once, the camera turning to it from wherever it was. Once it's over the same film can be played
 * and wound to any moment. The steps themselves, with their code and what went wrong, are in the thread above it.
 *
 * Live, a click opens the browser itself beside the chat; while it's there, only the words are left here.
 *
 * Uses:    film/FilmStage.tsx, film/timeline.ts, Touches.tsx (whatItDid), SiteIcon.tsx, chat-browser.ts
 * Used by: browser-step.tsx
 */
import type { BrowserTouch } from "@app/protocol"
import { cn } from "@app/ui"
import type { ToolPart } from "@app/ui/thread"
import { PauseIcon, PlayIcon, RotateCcwIcon } from "lucide-react"
import { type CSSProperties, useContext, useEffect, useMemo, useRef, useState } from "react"
import { pictureUrl } from "../../lib/picture-url.ts"
import { ChatBrowser } from "./chat-browser.ts"
import { FilmStage, type Moment, type Projector } from "./film/FilmStage.tsx"
import type { PageFiles } from "./film/page-files.ts"
import { type Came, filmOf } from "./film/timeline.ts"
import { SiteIcon } from "./SiteIcon.tsx"
import { whatItDid } from "./Touches.tsx"

/** One moment of the film: something touched, and the step it was part of. */
export interface Slide {
  key: string
  part: ToolPart
  touch: BrowserTouch
}

export function BrowserScene({
  slides,
  parts,
  live,
  hue,
  files,
}: {
  slides: Slide[]
  parts: ToolPart[]
  live: boolean
  hue: string
  files: PageFiles
}) {
  const [moment, setMoment] = useState<Moment>({ scene: 0, playing: false, ended: false })
  const projector = useRef<Projector>(null)
  const scrub = useRef<HTMLInputElement>(null)
  const count = useRef<HTMLSpanElement>(null)
  const browser = useContext(ChatBrowser)
  /** Seen beside the chat already: never twice. */
  const elsewhere = live && browser?.beside === true

  /** As it was live, or gone through at its ease: once it's over, from the first time you wind it or play it. */
  const [cut, setCut] = useState(!live)
  /** Where to go once it has been cut again, from 0 to 1. */
  const goTo = useRef<number | null>(null)

  /** Where the film was when each touch came, and what came of it: live, that's when they're shown. */
  const came = useRef<Came[] | null>(null)
  came.current ??= slides.map(() => ({ at: 0, after: 0 }))
  slides.forEach(({ touch }, index) => {
    const time = projector.current?.time() ?? 0
    const known = came.current?.[index]
    if (known === undefined) came.current?.push({ at: time })
    else if (known.after === undefined && touch.then !== undefined) known.after = time
  })

  // The thread draws again with every word that's written; the film only changes with what was touched.
  const touched = slides
    .map(
      ({ key, touch }) =>
        `${key}${touch.then ? "t" : ""}${touch.shot ? "s" : ""}${touch.around ? "a" : ""}${touch.after ? "b" : ""}`,
    )
    .join(" ")
  // biome-ignore lint/correctness/useExhaustiveDependencies: `touched` says when the slides have changed.
  const film = useMemo(
    () =>
      filmOf(
        slides.map(({ touch }) => touch),
        cut ? undefined : (came.current ?? []),
      ),
    [touched, cut],
  )
  // Joining while the agent works starts at what it does now; a finished one starts at the beginning.
  const [start] = useState(() => (live ? (film.scenes.at(-1)?.at ?? 0) : 0))

  useEffect(() => {
    if (!cut || goTo.current === null) return
    const place = goTo.current
    goTo.current = null
    projector.current?.seek(place * film.length)
    if (place === 0) projector.current?.play()
  }, [cut, film])

  /** Goes there in the film; the live one is cut into the one to look back at first. */
  function wind(place: number) {
    if (!cut) {
      goTo.current = place
      setCut(true)
    } else if (place === 0) {
      projector.current?.seek(0)
      projector.current?.play()
    } else {
      projector.current?.seek(place * film.length)
    }
  }

  const now = slides[moment.scene] ?? slides.at(-1)
  if (now === undefined) return null
  // Once the film has caught up, the words are those of what the agent is doing right now.
  const latest = parts.at(-1)
  const part = live && (moment.ended || elsewhere) && latest !== undefined ? latest : now.part
  const words = wordsOf(part)
  const Icon = moment.playing ? PauseIcon : moment.ended ? RotateCcwIcon : PlayIcon

  return (
    <div className="scene min-w-0" style={{ "--touch-hue": hue } as CSSProperties}>
      <div className="rounded-2xl bg-card shadow-[0_0_0_var(--hairline)_var(--border-surface-strong),var(--shadow-card)]">
        {!elsewhere && (
          <div className="relative">
            <FilmStage
              className="film-top"
              film={film}
              files={files}
              hue={hue}
              label={whatItDid(now.touch)}
              live={live}
              onMoment={setMoment}
              onTime={(time, read) => {
                if (scrub.current !== null) {
                  scrub.current.value = String(time)
                  scrub.current.style.setProperty("--at", `${(time / Math.max(1, film.length)) * 100}%`)
                }
                if (count.current !== null) {
                  const said =
                    read === null ? "" : `${Math.round(read.words * read.taken).toLocaleString()} words`
                  if (count.current.textContent !== said) count.current.textContent = said
                }
              }}
              projector={projector}
              start={start}
            />
            {live && browser !== null && (
              <button
                className="group/open absolute inset-0 z-40 grid cursor-pointer place-items-end justify-center pb-4 outline-none"
                onClick={browser.open}
                type="button"
              >
                <span className="rounded-full bg-card/90 px-3 py-1.5 text-ui-sm font-medium opacity-0 shadow-[var(--shadow-overlay)] transition-opacity duration-200 group-hover/open:opacity-100 group-focus-visible/open:opacity-100">
                  Open the browser
                </span>
              </button>
            )}
          </div>
        )}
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
          {!elsewhere && (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums empty:hidden" ref={count} />
          )}
          {live ? (
            <LiveMark />
          ) : (
            // On a phone, a row of their own: the words keep theirs.
            <span className="flex shrink-0 items-center justify-center gap-1.5 max-sm:order-last max-sm:w-full max-sm:pb-2.5">
              <button
                aria-label={moment.playing ? "Pause" : moment.ended ? "Play again" : "Play"}
                className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                onClick={() => {
                  if (moment.ended) wind(0)
                  else if (moment.playing) projector.current?.pause()
                  else projector.current?.play()
                }}
                type="button"
              >
                <Icon className="size-3.5" />
              </button>
              <input
                aria-label="Moment"
                aria-valuetext={`${moment.scene + 1} of ${slides.length}: ${whatItDid(now.touch)}`}
                className="scene-scrub w-28 max-sm:w-52"
                defaultValue={0}
                max={Math.round(film.length)}
                min={0}
                onChange={(event) => wind(Number(event.target.value) / Math.max(1, film.length))}
                ref={scrub}
                step={1}
                type="range"
              />
            </span>
          )}
        </div>
      </div>
    </div>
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
            src={pictureUrl(touch.after ?? touch.picture?.jpeg ?? "")}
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
