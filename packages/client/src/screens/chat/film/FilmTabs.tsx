/**
 * The browser's tabs along the top of the film, always in view: each a small picture of its website as it was last
 * seen. Going to one, its picture grows into the page, and the page it leaves shrinks back into its own.
 *
 *        ╭────╮ ╔════╗ ╭────╮
 *        │ W  │ ║ HN ║ │ Met│      the ring is on the one the agent is on
 *        ╰────╯ ╚════╝ ╰────╯
 *
 * While the camera is close they draw back, small and faint, and the page fades away towards them.
 *
 * Uses:    SiteIcon.tsx, timeline.ts, styles.css (.film-tab-*)
 * Used by: FilmStage.tsx (and placeTabs, for where a page goes)
 */
import type { Ref } from "react"
import { pictureUrl } from "../../../lib/picture-url.ts"
import { SiteIcon } from "../SiteIcon.tsx"
import type { Film, Row } from "./timeline.ts"

/** How high the row is; a picture in it, the shape of the agent's window; from the top; and from the next one. */
export const ROOF = 62
export const TAB_WIDTH = 72
const TAB_HEIGHT = 45
export const TAB_TOP = 10
const GAP = 10

/** Where each tab is, in the middle of the row. Only so many fit: the ones up to `on`, which matters now. */
export function placeTabs({ list, on }: Row, width: number) {
  const each = TAB_WIDTH + GAP
  const room = Math.max(2, Math.floor((width - GAP) / each))
  const place = list.findIndex((tab) => tab.id === on)
  const start = Math.max(0, Math.min(list.length - room, place - room + 1))
  const shown = list.slice(start, start + room)
  const left = (width - each * shown.length + GAP) / 2
  const at = (id: string) =>
    left + Math.max(0, Math.min(shown.length - 1, list.findIndex((tab) => tab.id === id) - start)) * each
  return { shown, at }
}

/** What each tab looked like when it was last seen, by its id. `known`: from the chat's other films. */
/** An empty page makes a picture this small, in letters: then the site's own icon says more. */
const EMPTY = 20_000

export function picturesBy(film: Film, view: number, known: Map<string, string>): Map<string, string> {
  const pictures = new Map(known)
  for (const { tab, picture } of film.views.slice(0, view + 1)) {
    if (tab !== undefined && picture !== undefined && picture.length > EMPTY) pictures.set(tab, picture)
  }
  return pictures
}

export function FilmTabs({
  row,
  pictures,
  width,
  bar,
}: {
  row: Row
  pictures: Map<string, string>
  width: number
  /** The film makes it small and faint while the camera is close. */
  bar: Ref<HTMLDivElement>
}) {
  const { shown, at } = placeTabs(row, width)
  const size = { top: TAB_TOP, width: TAB_WIDTH, height: TAB_HEIGHT }
  return (
    <div
      aria-hidden
      className="film-tabs pointer-events-none absolute inset-x-0 top-0 z-20"
      ref={bar}
      style={{ height: ROOF }}
    >
      {shown.map((tab) => {
        const picture = pictures.get(tab.id)
        return (
          <span
            className="film-tab absolute left-0 block"
            key={tab.id}
            style={{ ...size, transform: `translateX(${at(tab.id)}px)` }}
          >
            <span className="film-tab-in grid size-full place-items-center overflow-hidden rounded-[7px] bg-neutral-100 shadow-[0_0_0_0.5px_rgb(0_0_0/0.14),0_3px_10px_-2px_rgb(10_12_30/0.4)]">
              {picture === undefined ? (
                <SiteIcon url={tab.url} />
              ) : (
                <img
                  alt=""
                  className="film-tab-picture size-full object-cover object-top"
                  draggable={false}
                  src={pictureUrl(picture)}
                />
              )}
            </span>
          </span>
        )
      })}
      <span
        className="film-tab absolute left-0 block rounded-[9px] shadow-[0_0_0_2px_white,0_4px_14px_rgb(10_12_30/0.3)]"
        style={{
          top: TAB_TOP - 2,
          width: TAB_WIDTH + 4,
          height: TAB_HEIGHT + 4,
          transform: `translateX(${at(row.on) - 2}px)`,
        }}
      />
    </div>
  )
}
