/**
 * The agent reading a page, filmed: from the whole website, in to its text; the page's own lines come up through a band
 * that's in focus, each lit as it's taken in, the rest soft above and below; and back out.
 *
 *   ░░░░ What it read already ░░░░
 *   ▓▓▓▓ The line it's on ▓▓▓▓▓▓▓▓    ← in focus, marked from the left
 *   ░░░░ What comes next ░░░░░░░░░
 *
 * The page is drawn twice, moving together: soft, and sharp behind a band that keeps to the line being read.
 *
 * Uses:    TouchShot.tsx (clockVars, transformOf, restClass), Touches.tsx (asImage), styles.css (.read-*)
 * Used by: TouchShot.tsx
 */
import type { BrowserTouch } from "@app/protocol"
import { cn } from "@app/ui"
import type { CSSProperties } from "react"
import { asImage } from "./Touches.tsx"
import { clockVars, type Frame, type Rest, restClass, transformOf, windowVars } from "./TouchShot.tsx"

/** The closest it goes to the text. */
const CLOSEST = 1.2
/** Where the line being read is held, down the shot. */
const READING_LINE = 0.46

export function ReadShot({
  touch,
  frame,
  width,
  height,
  playing,
  rest,
  pace,
}: {
  /** The whole website, and where the camera sets off from. */
  frame: Frame
  touch: BrowserTouch
  width: number
  height: number
  playing: boolean
  rest?: Rest
  pace: number
}) {
  const { around } = touch
  const lines = touch.lines ?? []
  const first = lines[0]
  const last = lines.at(-1)
  if (around === undefined || first === undefined || last === undefined) return null

  const left = Math.min(...lines.map((line) => line.x))
  const right = Math.max(...lines.map((line) => line.x + line.width))
  const scale = Math.min(
    CLOSEST,
    Math.max((width / around.width) * 1.15, (height / around.height) * 1.02, (width * 0.86) / (right - left)),
  )
  const across = Math.min(0, Math.max(width - around.width * scale, width / 2 - ((left + right) / 2) * scale))
  /** The camera on a line, and how far down the shot the line is then: by the page's ends, it's not in the middle. */
  const on = (line: { y: number; height: number }) => {
    const middle = (line.y + line.height / 2) * scale
    const top = Math.min(0, Math.max(height - around.height * scale, height * READING_LINE - middle))
    return { camera: transformOf({ left: across, top, scale }), band: `${top + middle}px` }
  }
  const page = { width: around.width, height: around.height }

  return (
    <span
      className={cn("absolute inset-0 block overflow-hidden", restClass(rest))}
      style={
        {
          ...clockVars(touch, pace),
          ...windowVars(frame.whole),
          "--whole": transformOf(frame.whole),
          "--wide": transformOf(frame.wide),
          "--read-from": on(first).camera,
          "--read-to": on(last).camera,
          "--band-from": on(first).band,
          "--band-to": on(last).band,
          "--lines": lines.length,
        } as CSSProperties
      }
    >
      <span
        className={cn("read-page shot-window absolute top-0 left-0 block", playing && "read-on")}
        style={page}
      >
        <img
          alt=""
          className={cn("read-soft absolute inset-0 size-full max-w-none", playing && "shot-defocus")}
          draggable={false}
          src={asImage(around.jpeg)}
        />
      </span>
      <span className={cn("read-band absolute inset-0 block", playing && "read-band-on")}>
        <span
          className={cn(
            "read-page shot-window shot-window-flat absolute top-0 left-0 block",
            playing && "read-on",
          )}
          style={page}
        >
          <img
            alt=""
            className="absolute inset-0 size-full max-w-none"
            draggable={false}
            src={asImage(around.jpeg)}
          />
          {lines.map((line, index) => (
            <span
              className={cn("read-mark absolute block rounded-[3px]", playing && "read-marking")}
              key={`${line.x} ${line.y}`}
              style={
                {
                  left: line.x - 3,
                  top: line.y - 1,
                  width: line.width + 6,
                  height: line.height + 2,
                  "--nth": index,
                } as CSSProperties
              }
            />
          ))}
        </span>
      </span>
      <span className={cn("shot-light absolute inset-0 block", playing && "shot-light-in")} />
    </span>
  )
}
