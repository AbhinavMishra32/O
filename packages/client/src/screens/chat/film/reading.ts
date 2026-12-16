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
import type { Film } from "./timeline.ts"

/** How much a word grows, and how long it takes to colour as the reading gets to it, and to fade again. */
const GROWS = 0.025
const UP = 70
const DOWN = 260

export class Reading {
  readonly read: Film["reads"][number]
  readonly frame: PageFrame
  private lines: HTMLSpanElement[]
  private words: Words
  private hue: string
  private lit = new Set<HTMLElement>()

  constructor(read: Film["reads"][number], frame: PageFrame) {
    this.read = read
    this.frame = frame
    this.hue = getComputedStyle(frame.window).getPropertyValue("--touch-hue")
    this.words = frame.words(read.lines)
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
    const { at, line: each, lines } = this.read
    this.lines.forEach((line, index) => {
      const lit = clamp((time - at - index * each) / each)
      const gone = ease((time - at - (index + 2) * each) / 600)
      line.style.transform = `scaleX(${lit})`
      line.style.opacity = String(lit === 0 ? 0 : 1 - gone * 0.7)
    })
    for (const { element, line, along } of this.words.list) {
      const since = time - at - (line + along) * each
      const near = since < 0 ? ease(1 + since / UP) : 1 - ease(since / DOWN)
      if (near > 0.01) {
        element.style.transform = `scale(${1 + near * GROWS})`
        element.style.color = `color-mix(in oklab, ${this.hue} ${Math.round(near * 100)}%, currentColor)`
        this.lit.add(element)
      } else if (this.lit.delete(element)) {
        element.style.transform = ""
        element.style.color = ""
      }
    }
    return clamp((time - at) / (lines.length * each))
  }
}
