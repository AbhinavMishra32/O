/**
 * One thing the agent touches, filmed the way a good screen recording is: the whole website, fitted in the frame; it
 * scrolls to where the element is, if it had to; then the camera comes close, the page around softens the further it
 * is, and the element lifts a little off it to be pressed or typed in. With nothing more to do there, the camera goes
 * back out to the whole website. Going to a page and scrolling are seen whole all along. Whole, it's a window over the
 * stage's wallpaper, its tabs above it; close, it fills the stage.
 *
 *   camera      whole → close → whole, on a spring
 *     page      scrolled there: scroll, then around (protocol BrowserTouch)
 *       far     the whole of it, softest
 *       mid     around the element, softer
 *       near    right by the element, in focus
 *       lifted  the element itself: picture, then after, its typed words uncovered letter by letter
 *
 * Everything inside the camera is in the page's own pixels, from the top left of `around`. frameShot says how the
 * camera is held; clockVars when each thing happens.
 *
 * Uses:    Touches.tsx (KEYS, asImage, clockOf, shortAddress), SiteIcon.tsx, styles.css (.shot-*, .touch-*)
 * Used by: BrowserScene.tsx, Touches.tsx (a chip pointed at)
 */
import type { BrowserTouch } from "@app/protocol"
import { cn } from "@app/ui"
import type { CSSProperties } from "react"
import { ReadShot } from "./ReadShot.tsx"
import { SiteIcon } from "./SiteIcon.tsx"
import { asImage, clockOf, KEYS, lineMs, movesTab, shortAddress, wordsMs } from "./Touches.tsx"

/** Where the element is held, down the shot: just above the middle. */
const EYE_LINE = 0.48
/** The closest the camera goes: near enough to read, far enough to know where you are. */
const CLOSEST = 1.3

type Box = { x: number; y: number; width: number; height: number }

/** How the camera is held: how big a pixel of the page is, and where the page's piece is put. */
export interface Hold {
  scale: number
  left: number
  top: number
}

export interface Frame {
  /** All of the website: where the camera is when nothing's being used. */
  whole: Hold
  /** Where it sets off from: the whole, or the last thing on the same page. */
  wide: Hold
  /** Half way, further back, from one thing straight to another; null when there's nothing to back off from. */
  between: Hold | null
  close: Hold
  /** Still on the page the last touch was on. */
  continues: boolean
  /** The element in the page's piece; null for an address, or a key pressed nowhere in particular. */
  element: Box | null
  /** Where it ends up in the shot, for the cursor, and where it is once the camera is back out. */
  seen: Box | null
  seenWhole: Box | null
}

/** This far apart on the page, the camera goes all the way out between two things. */
const FAR = 260
/** Seen whole, the page leaves this much of the stage around it for the wallpaper. */
const WINDOW = 0.92

/**
 * `last` is the touch before it: on the same page, the camera sets off from there, unless it had gone back out
 * (`rested`). `roof` is kept clear at the top when the page is seen whole, for the tabs.
 */
export function frameShot(
  touch: BrowserTouch,
  width: number,
  height: number,
  last?: BrowserTouch,
  rested = false,
  roof = 0,
): Frame {
  const { picture, box } = touch
  const page = pageOf(touch)
  const element =
    picture === undefined || box === undefined
      ? null
      : {
          // Only as much of a big element as was pictured.
          x: page.x + Math.max(0, box.x),
          y: page.y + Math.max(0, box.y),
          width: Math.min(picture.width, box.x + box.width) - Math.max(0, box.x),
          height: Math.min(picture.height, box.y + box.height) - Math.max(0, box.y),
        }
  /** Close, at a scale, on a place; the page fills the shot, so by its edge the place is off the middle. */
  const hold = (scale: number, x: number, y: number): Hold => ({
    scale,
    left: Math.min(0, Math.max(width - page.width * scale, width / 2 - x * scale)),
    top: Math.min(0, Math.max(height - page.height * scale, height * EYE_LINE - y * scale)),
  })
  const fills = Math.max(width / page.width, height / page.height)
  const fits = Math.min(width / page.width, (height - roof) / page.height) * WINDOW
  const whole: Hold = {
    scale: fits,
    left: (width - page.width * fits) / 2,
    // With tabs above it, up closer to them.
    top: roof + (height - roof - page.height * fits) * (roof > 0 ? 0.3 : 0.5),
  }
  const seenAt = ({ left, top, scale }: Hold): Box | null =>
    element && {
      x: left + element.x * scale,
      y: top + element.y * scale,
      width: element.width * scale,
      height: element.height * scale,
    }

  const x = element === null ? page.width / 2 : element.x + element.width / 2
  const y = element === null ? page.height / 2 : element.y + element.height / 2
  const near =
    element === null
      ? fits
      : Math.max(
          fills * 1.12,
          Math.min((width * 0.62) / element.width, (height * 0.34) / element.height, CLOSEST),
        )
  const close = element === null ? whole : hold(near, x, y)

  const from = placeOn(page, last)
  const wasNear =
    from === null || last === undefined || rested
      ? fits
      : frameShot(last, width, height, undefined, false, roof).close.scale
  const wide = from === null || wasNear <= fits ? whole : hold(wasNear, from.x, from.y)
  let between: Hold | null = null
  if (from !== null && wasNear > fits && element !== null) {
    const out = Math.min(1, Math.hypot(from.x - x, from.y - y) / FAR)
    const nearest = Math.min(wasNear, near)
    between = out === 1 ? whole : hold(nearest + (fills - nearest) * out, (from.x + x) / 2, (from.y + y) / 2)
  }
  return {
    whole,
    wide,
    between,
    close,
    continues: from !== null,
    element,
    seen: seenAt(close),
    seenWhole: seenAt(whole),
  }
}

/** The camera can go straight on from `last` to this one; if not, it goes back out to the whole website first. */
export function goesOn(touch: BrowserTouch, last: BrowserTouch): boolean {
  if (last.kind === "go" || last.kind === "scroll") return true
  if (movesTab(touch) || touch.kind === "read" || last.kind === "read") return false
  return touch.picture !== undefined && touch.box !== undefined && placeOn(pageOf(touch), last) !== null
}

/** Where the last touch was, in this one's piece of page; null when that was another page, or far off it. */
function placeOn(
  page: ReturnType<typeof pageOf>,
  last: BrowserTouch | undefined,
): { x: number; y: number } | null {
  const was = last?.around
  if (was?.page === undefined || page.page === undefined || was.page.url !== page.page.url) return null
  const box = last?.box ?? { x: was.width / 2, y: was.height / 2, width: 0, height: 0 }
  const x = was.page.x + was.x + box.x + box.width / 2 - page.page.x
  const y = was.page.y + was.y + box.y + box.height / 2 - page.page.y
  return y < -80 || y > page.height + 80 ? null : { x, y }
}

/** The piece of page it's on; the element's own picture, for one with nothing around it. */
function pageOf(touch: BrowserTouch): Omit<NonNullable<BrowserTouch["around"]>, "jpeg"> & { jpeg?: string } {
  const { around, picture } = touch
  return (
    around ?? {
      width: picture?.width ?? 1280,
      height: picture?.height ?? 800,
      x: 0,
      y: 0,
      jpeg: picture?.jpeg,
    }
  )
}

/** When each thing happens, for styles.css. */
export function clockVars(touch: BrowserTouch, pace = 1): CSSProperties {
  const { tabs, scroll, zoom, arrive } = clockOf(touch, pace)
  return {
    "--pace": pace,
    "--tabs": `${tabs}ms`,
    "--scroll": `${scroll}ms`,
    "--zoom": `${zoom}ms`,
    "--arrive": `${arrive}ms`,
    "--touch-typing": `${wordsMs(touch) * pace}ms`,
    "--line": `${lineMs(touch) * pace}ms`,
  } as CSSProperties
}

export function TouchShot({
  touch,
  width,
  height,
  playing,
  behind,
  last,
  rested = false,
  rest,
  roof = 0,
  pace = 1,
}: {
  touch: BrowserTouch
  width: number
  height: number
  /** Touched now; otherwise as it was left. */
  playing: boolean
  /** The page to have behind a touch that has none of its own. */
  behind?: BrowserTouch["around"]
  /** The touch before it, for the camera to set off from. */
  last?: BrowserTouch
  /** The camera had gone back out after that one. */
  rested?: boolean
  /** Nothing more to do here: the camera goes back out to the whole website, or is there already. */
  rest?: Rest
  /** Kept clear at the top for the tabs, when it's seen whole. */
  roof?: number
  pace?: number
}) {
  const filmed =
    touch.around === undefined && touch.picture === undefined && behind ? { ...touch, around: behind } : touch
  const frame = frameShot(filmed, width, height, last, rested, roof)
  const { element } = frame
  const page = pageOf(filmed)
  const scroll = touch.scroll ?? []
  const first = scroll[0]
  const eye = element ?? { x: page.width / 2, y: page.height * EYE_LINE, width: 0, height: 0 }

  // Going somewhere: nothing's there until the address is in, then the page comes, sharp.
  const going = touch.kind === "go"
  const wordsAlone = element === null && (touch.kind === "type" || (touch.fresh === true && playing))
  // Nothing to look at more closely: all of it is in focus.
  const sharp = element === null
  if (touch.kind === "read" && touch.around !== undefined) {
    return (
      <ReadShot
        frame={frame}
        height={height}
        pace={pace}
        playing={playing}
        rest={rest}
        touch={touch}
        width={width}
      />
    )
  }

  return (
    <span
      className={cn("absolute inset-0 block overflow-hidden", restClass(rest))}
      style={{ ...clockVars(touch, pace), ...windowVars(frame.whole) }}
    >
      {touch.fresh === true && playing && (
        // A new tab: an empty page, until the address is in.
        <span
          className="shot-window absolute top-0 left-0 block origin-top-left"
          style={{ width: page.width, height: page.height, transform: transformOf(frame.whole) }}
        />
      )}
      <span
        className={cn(
          "shot-camera shot-window absolute top-0 left-0 block",
          playing && !going && (frame.between === null ? "shot-zoom" : "shot-pan"),
          playing && going && touch.around !== undefined && "shot-arrive",
          going && touch.around === undefined && playing && "opacity-0",
        )}
        style={
          {
            width: page.width,
            height: page.height,
            "--whole": transformOf(frame.whole),
            "--wide": transformOf(frame.wide),
            "--close": transformOf(frame.close),
            "--between": transformOf(frame.between ?? frame.close),
            "--eye": `${eye.x + eye.width / 2}px ${eye.y + eye.height / 2}px`,
            "--reach-x": `${eye.width / 2}px`,
            "--reach-y": `${eye.height / 2}px`,
          } as CSSProperties
        }
      >
        <span
          className={cn("absolute inset-0 block", playing && first !== undefined && "shot-scroll")}
          // From the middle of the window it was at.
          style={
            {
              "--from": `${first === undefined ? 0 : page.height / 2 - (first.top + first.height / 2)}px`,
            } as CSSProperties
          }
        >
          {page.jpeg !== undefined &&
            (["far", "mid", "near"] as const).map((depth) =>
              sharp && depth !== "far" ? null : (
                <span className={cn("absolute inset-0 block", `shot-${depth}`)} key={depth}>
                  <span
                    className={cn(
                      "absolute inset-0 block",
                      !sharp && `shot-${depth}-blur`,
                      playing && !sharp && frame.between === null && "shot-defocus",
                    )}
                  >
                    {depth === "far" &&
                      playing &&
                      scroll.map(({ jpeg, top, height }) => (
                        <img
                          alt=""
                          className="absolute left-0 w-full max-w-none"
                          draggable={false}
                          key={top}
                          src={asImage(jpeg)}
                          style={{ top, height }}
                        />
                      ))}
                    <img
                      alt=""
                      className="absolute inset-0 size-full max-w-none"
                      draggable={false}
                      src={asImage(page.jpeg ?? "")}
                    />
                  </span>
                </span>
              ),
            )}
          {element !== null && <Lifted element={element} playing={playing} touch={touch} />}
        </span>
      </span>
      {!sharp && <span className={cn("shot-light absolute inset-0 block", playing && "shot-light-in")} />}
      {(touch.kind === "press" || wordsAlone) && (
        <ShotWords playing={playing} touch={touch} under={frame.seen} width={width} />
      )}
    </span>
  )
}

/** Back out to the whole website: on its way, or there. */
export type Rest = "going" | "done"

export function restClass(rest: Rest | undefined): string | undefined {
  return rest && (rest === "going" ? "shot-rest shot-resting" : "shot-rest")
}

/** The page's corners and shadow, as big as they'd be with it seen whole. */
export function windowVars(whole: Hold): CSSProperties {
  return { "--px": `${1 / whole.scale}px` } as CSSProperties
}

export function transformOf({ left, top, scale }: Hold): string {
  return `translate(${left}px, ${top}px) scale(${scale})`
}

/**
 * The element, up off the page, in its own shape. Only what has one (a button, a field) and was pictured whole: a link
 * or a heading stays in the page, with only the light of the press on it, so nothing's shown that isn't there.
 */
function Lifted({ touch, element, playing }: { touch: BrowserTouch; element: Box; playing: boolean }) {
  const { picture, box, after, look } = touch
  if (picture === undefined || box === undefined) return null
  const typed = touch.kind === "type"
  const lifts = hasShape(touch)
  const light = playing && !typed && (
    <span className="touch-light absolute top-1/2 left-1/2 block size-40 rounded-full" />
  )
  return (
    <span
      className={cn("absolute block", lifts && playing && !typed && "touch-press")}
      style={{ left: element.x, top: element.y, width: element.width, height: element.height }}
    >
      <span
        className={cn("block size-full", lifts && "shot-lift", lifts && playing && "shot-lift-in")}
        style={{ borderRadius: lifts ? Math.max(2, look?.radius ?? 5) : 0 }}
      >
        <span className="relative block size-full overflow-hidden" style={{ borderRadius: "inherit" }}>
          {[picture.jpeg, after].map((jpeg, index) =>
            jpeg === undefined ? null : (
              <span
                className={cn(
                  "absolute inset-0 block",
                  playing && index === 1 && (typed ? "touch-type" : "touch-answer"),
                )}
                key={index === 0 ? "before" : "after"}
              >
                <img
                  alt=""
                  className="absolute max-w-none"
                  draggable={false}
                  src={asImage(jpeg)}
                  style={{
                    width: picture.width,
                    height: picture.height,
                    left: -Math.max(0, box.x),
                    top: -Math.max(0, box.y),
                  }}
                />
              </span>
            ),
          )}
          {lifts && light}
        </span>
        {!lifts && light}
      </span>
    </span>
  )
}

/** It's drawn as a thing of its own on the page, and all of it is in the picture. */
export function hasShape({ look, picture, box }: BrowserTouch): boolean {
  if (look === undefined || look.plain || picture === undefined || box === undefined) return false
  return (
    box.x >= -1 &&
    box.y >= -1 &&
    box.x + box.width <= picture.width + 1 &&
    box.y + box.height <= picture.height + 1
  )
}

/** An address, a key, or words typed nowhere in particular, in front of the page; a key beside the field it's for. */
function ShotWords({
  touch,
  playing,
  under,
  width,
}: {
  touch: BrowserTouch
  playing: boolean
  under: Box | null
  width: number
}) {
  const text = touch.text ?? ""
  const place: CSSProperties =
    under === null
      ? { left: "50%", top: `${EYE_LINE * 100}%`, translate: "-50% -50%" }
      : {
          // Below the field, not over it, and never off the side.
          left: Math.min(width - 60, Math.max(60, under.x + under.width / 2)),
          top: under.y + under.height + 14,
          translate: "-50% 0",
        }
  if (touch.kind === "press") {
    return (
      <span className="shot-key absolute block" style={place}>
        <span className={cn("shot-lift block rounded-xl", playing && "shot-key-in")}>
          <span
            className={cn(
              "grid h-12 min-w-14 grid-flow-col place-items-center whitespace-nowrap rounded-xl bg-linear-to-b from-white to-neutral-100 px-4 text-lg font-medium text-neutral-800 shadow-[inset_0_-3px_0_rgb(0_0_0/0.07)]",
              playing && "touch-press",
            )}
          >
            {KEYS[text] ?? text}
          </span>
        </span>
      </span>
    )
  }
  const address = touch.kind === "go"
  return (
    <span className="absolute block max-w-[80%]" style={place}>
      <span
        className={cn(
          "shot-lift flex h-12 min-w-48 items-center gap-2.5 rounded-full bg-white/85 pr-6 pl-4.5 text-neutral-900 backdrop-blur-xl",
          playing && "shot-lift-in",
          address && playing && "shot-gone",
        )}
      >
        {address && <SiteIcon url={text} />}
        <span className={cn("min-w-0 truncate text-base", playing && "touch-type")}>
          {address ? shortAddress(text) : text}
        </span>
      </span>
    </span>
  )
}
