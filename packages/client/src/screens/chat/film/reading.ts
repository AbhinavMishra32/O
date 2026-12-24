/**
 * The page being read: a line lights up as the agent goes along it, and the word it's at takes the agent's colour,
 * a touch bigger, and lets it go again, like a finger under the text.
 *
 *   const reading = new Reading(read, frame)
 *   reading.draw(time)   → 0.4     how much of it has been read
 *   reading.close()      the page is as it was
 *
 * The words are the page's own (PageFrame.words); a page that's only a picture has just its lines lit.
 *
 * Uses:    PageFrame.ts, motion.ts, timeline.ts, styles.css (.film-line)
 * Used by: FilmStage.tsx
 */
import { clamp, ease } from "./motion.ts"
import type { PageFrame, Words } from "./PageFrame.ts"
import { lineAt, type Read, timeOf } from "./timeline.ts"

/** How much a word grows, and how long it takes to colour as the reading gets to it, and to fade again. */
const GROWS = 0.025
const UP = 70
const DOWN = 260

export class Reading {
  readonly read: Read
  readonly frame: PageFrame
  private lines: HTMLSpanElement[]
  /** When each word is read, and when each line is behind it. */
  private times: number[]
  private behind: number[]
  private words: Words
  private hue: string
  private lit = new Set<HTMLElement>()

  constructor(read: Read, frame: PageFrame) {
    this.read = read
    this.frame = frame
    this.hue = getComputedStyle(frame.window).getPropertyValue("--touch-hue")
    this.words = frame.words(read.lines)
    this.times = this.words.list.map(({ line, along }) => timeOf(read, line + along))
    this.behind = read.lines.map((_, index) => timeOf(read, Math.min(index + 2, read.lines.length)))
    this.lines = read.lines.map(({ x, y, width, height }) => {
      const line = document.createElement("span")
      line.className = "film-line"
      Object.assign(line.style, {
        left: `${x - 3}px`,
        top: `${y - 1}px`,
        width: `${width + 6}px`,
        height: `${height + 2}px`,
      })
      frame.window.append(line)
      return line
    })
  }

  close(): void {
    for (const line of this.lines) line.remove()
    this.words.close()
  }

  draw(time: number): number {
    const at = lineAt(this.read, time)
    this.lines.forEach((line, index) => {
      const lit = clamp(at - index)
      const gone = ease((time - (this.behind[index] ?? time)) / 600)
      line.style.transform = `scaleX(${lit})`
      line.style.opacity = String(lit === 0 ? 0 : 1 - gone * 0.7)
    })
    this.words.list.forEach(({ element }, index) => {
      const since = time - (this.times[index] ?? time)
      const near = since < 0 ? ease(1 + since / UP) : 1 - ease(since / DOWN)
      if (near > 0.01) {
        element.style.transform = `scale(${1 + near * GROWS})`
        element.style.color = `color-mix(in oklab, ${this.hue} ${Math.round(near * 100)}%, currentColor)`
        this.lit.add(element)
      } else if (this.lit.delete(element)) {
        element.style.transform = ""
        element.style.color = ""
      }
    })
    return clamp(at / this.read.lines.length)
  }
}
