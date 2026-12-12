/**
 * The browser's tabs along the top of the film: each a small picture of its website as it was last seen, over the same
 * wallpaper as the page. Going to one, its picture grows into the page, and the page it leaves shrinks back into its
 * own (styles.css, .space-*). A new one grows in; when one is closed the others close up.
 *
 *        ╭────╮ ╔════╗ ╭────╮
 *        │ W  │ ║ HN ║ │ Met│      the ring is on the one the agent is on
 *        ╰────╯ ╚════╝ ╰────╯
 *   ╭──────────────────────────────╮
 *   │ the page                     │   TouchShot.tsx, in front: zoomed in, it covers them
 *
 * There once the agent has had more than one tab open. tabsAt says which there are at a moment of the film, since a
 * touch only says when they change (protocol BrowserTouch.tabs); picturesAt what each looked like; placeTabs where
 * each one is.
 *
 * Uses:    SiteIcon.tsx, Touches.tsx (asImage), styles.css (.tabs-*)
 * Used by: BrowserScene.tsx
 */
import type { BrowserTab, BrowserTouch } from "@app/protocol"
import type { CSSProperties } from "react"
import { SiteIcon } from "./SiteIcon.tsx"
import { asImage } from "./Touches.tsx"
import type { Hold } from "./TouchShot.tsx"

/** How high the row is; a picture in it, the shape of the agent's window; from the top; and from the next one. */
export const ROW = 60
const WIDTH = 72
const HEIGHT = 45
const TOP = 12
const GAP = 10

export interface TabRow {
  list: BrowserTab[]
  /** The one it's on. */
  on: string
}

/** The tabs at a moment of the film; null while there has only been one. */
export function tabsAt(touches: BrowserTouch[], index: number): TabRow | null {
  let row: TabRow | null = null
  let many = false
  for (const { tabs, kind, text } of touches.slice(0, index + 1)) {
    if (tabs !== undefined) {
      row = { list: tabs.list.filter(({ state }) => state !== "closed"), on: tabs.to }
      many ||= tabs.list.length > 1
    }
    // Its name is only known the next time the tabs change: until then, where it went.
    if (kind === "go" && text !== undefined && row !== null) {
      const on: string = row.on
      row = { on, list: row.list.map((tab) => (tab.id === on ? { ...tab, url: text, title: "" } : tab)) }
    }
  }
  return many ? row : null
}

/** What each tab looked like when it was last seen, by its id. */
export function picturesAt(touches: BrowserTouch[], index: number): Record<string, string> {
  const pictures: Record<string, string> = {}
  let on: string | undefined
  let last: string | undefined
  for (const { tabs, around } of touches.slice(0, index + 1)) {
    if (tabs !== undefined) {
      // Which tab it had been on is only said now.
      if (on === undefined && last !== undefined) pictures[tabs.from] = last
      on = tabs.to
    }
    if (around === undefined) continue
    last = around.jpeg
    if (on !== undefined) pictures[on] = last
  }
  return pictures
}

/** Where each tab is, in the middle of the row. Only so many fit: the ones around `ids`, which matter now. */
export function placeTabs<T extends { id: string }>(list: T[], ids: string[], width: number) {
  const each = WIDTH + GAP
  const room = Math.max(2, Math.floor((width - GAP) / each))
  const furthest = Math.max(0, ...ids.map((id) => list.findIndex((tab) => tab.id === id)))
  const start = Math.max(0, Math.min(list.length - room, furthest - room + 1))
  const shown = list.slice(start, start + room)
  const left = (width - each * shown.length + GAP) / 2
  const at = (id: string) => left + Math.max(0, list.findIndex((tab) => tab.id === id) - start) * each
  return { shown, at }
}

/** For styles.css: how a shot is held when its page (`whole`, this wide) lies exactly over its tab's picture. */
export function slotVars(left: number, whole: Hold, pageWidth: number): CSSProperties {
  const scale = WIDTH / (whole.scale * pageWidth)
  return {
    "--slot": `translate(${left - whole.left * scale}px, ${TOP - whole.top * scale}px) scale(${scale})`,
  } as CSSProperties
}

/** The middle of a tab's picture, for the cursor. */
export function middleOf(left: number): { x: number; y: number } {
  return { x: left + WIDTH * 0.55, y: TOP + HEIGHT * 0.55 }
}

export function SceneTabs({
  row,
  pictures,
  from,
  shown: shownAt,
  width,
  style,
}: {
  row: TabRow
  pictures: Record<string, string>
  /** The tab it's coming from, kept in view while it goes to another. */
  from: string | undefined
  /** When the page of the one it's on is first seen, in ms: its first picture waits for that. */
  shown: number
  width: number
  style: CSSProperties
}) {
  const { shown, at } = placeTabs(row.list, [row.on, from ?? ""], width)
  const size = { top: TOP, width: WIDTH, height: HEIGHT }
  return (
    <div aria-hidden className="tabs-row absolute inset-x-0 top-0" style={{ ...style, height: ROW }}>
      {shown.map((tab) => (
        <span
          className="tabs-tab absolute left-0 block"
          key={tab.id}
          style={{ ...size, transform: `translateX(${at(tab.id)}px)` }}
        >
          <span className="tabs-open grid size-full place-items-center overflow-hidden rounded-[7px] bg-white shadow-[0_0_0_0.5px_rgb(0_0_0/0.12),0_3px_10px_-2px_rgb(10_12_30/0.35)]">
            {pictures[tab.id] === undefined ? (
              <SiteIcon url={tab.url} />
            ) : (
              <img
                alt=""
                className="tabs-picture size-full object-cover object-top"
                draggable={false}
                src={asImage(pictures[tab.id] ?? "")}
                style={{ animationDelay: `${tab.id === row.on ? shownAt : 0}ms` }}
              />
            )}
          </span>
        </span>
      ))}
      <span
        className="tabs-light absolute left-0 block rounded-[9px] shadow-[0_0_0_2px_white,0_4px_14px_rgb(10_12_30/0.3)]"
        style={{
          top: TOP - 2,
          width: WIDTH + 4,
          height: HEIGHT + 4,
          transform: `translateX(${at(row.on) - 2}px)`,
        }}
      />
    </div>
  )
}
