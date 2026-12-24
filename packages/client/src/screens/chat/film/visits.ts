/**
 * What's left of a film once it's over: the websites the agent was on. The few where it did the most are there with
 * their page, as it was when it did what says the most; the others are only named (Visits.tsx).
 *
 *   visitsOf(touches, film)  → [{ site: "mozilla.org", did: "Clicked Learn more", page, press, … }, …]
 *   mainOf(visits, 3)        → { main: [three with a page], extra: [the others] }   both in the order it went
 *   numbersOf(touches)       → ["6 sites", "11 clicks", "9.6K words read"]
 *
 * Uses:    timeline.ts
 * Used by: Visits.tsx, BrowserScene.tsx
 */
import type { BrowserTouch } from "@app/protocol"
import type { Film } from "./timeline.ts"

export interface Visit {
  /** "wikipedia.org", whichever of its languages or parts it was. */
  site: string
  /** For its icon. */
  url: string
  /** When the film first comes to it, and the tab it was in last. */
  at: number
  tab: string | undefined
  /** "Clicked Learn more" */
  did: string
  /** Its page: a JPEG, base64. None when it never got to show anything. */
  page: string | undefined
  /** What it clicked or typed in on that page, from 0 to 1 across and down. */
  press: { x: number; y: number; width: number; height: number } | undefined
  /** The film ended on it. */
  last: boolean
  /** How much there is to show and say: the most first when there isn't room for all. */
  weight: number
}

/** An empty page makes a picture this small, in letters. */
const EMPTY = 20_000
/** Getting a notice out of the way, or past the menu: only worth telling when there was nothing else. */
const NOTICE =
  /^(close|dismiss|accept|reject|decline|allow|agree|got it|no,? thanks|ok(ay)?|continue without|skip to)\b|cookie/i

export function visitsOf(touches: BrowserTouch[], film: Film): Visit[] {
  const sites = new Map<string, { touch: BrowserTouch; at: number; end: number }[]>()
  touches.forEach((touch, index) => {
    const site = siteOf(touch)
    if (site === "") return
    const { at = 0, end = 0 } = film.scenes[index] ?? {}
    sites.set(site, [...(sites.get(site) ?? []), { touch, at, end }])
  })
  const end = touches.map(siteOf).findLast((site) => site !== "")
  return [...sites].map(([site, all]) => {
    const used = all.filter(({ touch }) => ["click", "dblclick", "type"].includes(touch.kind))
    const words = all.reduce((sum, { touch }) => sum + (touch.words ?? 0), 0)
    const main =
      used.findLast(({ touch }) => !NOTICE.test(touch.name ?? "")) ?? (words === 0 ? used.at(-1) : undefined)
    const seen =
      pageAt(film, main) ?? all.reduce<Seen | undefined>((last, one) => pageAt(film, one) ?? last, undefined)
    return {
      site,
      url: addressOf(all[0]?.touch) || `https://${site}`,
      at: all[0]?.at ?? 0,
      tab: all.findLast(({ touch }) => touch.tabs !== undefined)?.touch.tabs?.to,
      did: main !== undefined ? usedWords(main.touch) : words > 0 ? `Read ${short(words)} words` : "Opened",
      page: seen?.page,
      press: main === undefined ? undefined : seen?.press,
      last: site === end,
      weight:
        (seen === undefined ? 0 : 100) +
        (main === undefined ? 0 : 10) +
        Math.min(9, used.length + (words > 0 ? 1 : 0)),
    }
  })
}

type Seen = Pick<Visit, "page" | "press">

/** The page as it was in a scene, at the press when there's one: with what was pressed still on it. */
function pageAt(film: Film, scene: { at: number; end: number } | undefined): Seen | undefined {
  if (scene === undefined) return undefined
  const press = film.presses.find(({ at, box }) => box !== undefined && at >= scene.at && at <= scene.end)
  const view = film.views.findLast(({ at }) => at <= (press?.at ?? scene.end))
  if (view?.picture === undefined || view.picture.length <= EMPTY) return undefined
  const box = press?.box
  const { width, height } = view
  return {
    page: view.picture,
    press: box && {
      x: box.x / width,
      y: box.y / height,
      width: box.width / width,
      height: box.height / height,
    },
  }
}

/** The few with the most to show, the one it ended on always, and the others. */
export function mainOf(visits: Visit[], most: number): { main: Visit[]; extra: Visit[] } {
  const first = visits
    .filter(({ page }) => page !== undefined)
    .sort((one, other) => Number(other.last) - Number(one.last) || other.weight - one.weight)
    .slice(0, most)
  return {
    main: visits.filter((one) => first.includes(one)),
    extra: visits.filter((one) => !first.includes(one)),
  }
}

function usedWords({ kind, text, name }: BrowserTouch): string {
  if (kind === "type") return text ? `Typed “${text}”` : "Typed"
  return `Clicked ${text ?? name ?? "the page"}`
}

/** The trip in numbers, the ones there are. */
export function numbersOf(touches: BrowserTouch[]): string[] {
  const sites = new Set(touches.map(siteOf).filter((site) => site !== ""))
  const clicks = touches.filter(({ kind }) => kind === "click" || kind === "dblclick").length
  const words = touches.reduce((sum, { words = 0 }) => sum + words, 0)
  const many = (count: number, one: string) =>
    count === 0 ? [] : [`${count} ${one}${count === 1 ? "" : "s"}`]
  return [
    ...many(sites.size, "site"),
    ...many(clicks, "click"),
    ...(words === 0 ? [] : [`${short(words)} words read`]),
  ]
}

function short(count: number): string {
  if (count < 1_000) return String(count)
  return `${count < 10_000 ? (count / 1_000).toFixed(1).replace(".0", "") : Math.round(count / 1_000)}K`
}

function addressOf(touch: BrowserTouch | undefined): string {
  if (touch === undefined) return ""
  if (touch.kind === "go") return touch.then?.url ?? touch.text ?? ""
  return touch.shot?.url ?? (touch.site === "" ? "" : `https://${touch.site}`)
}

/** "https://ja.wikipedia.org/x" → "wikipedia.org", "bbc.co.uk" stays. An address with a number or a port, whole. */
export function siteOf(touch: BrowserTouch): string {
  let host = ""
  try {
    host = new URL(addressOf(touch)).host
  } catch {
    return ""
  }
  if (/:|^[\d.]+$/.test(host)) return host
  const parts = host.split(".")
  const last = parts.at(-1) ?? ""
  const before = parts.at(-2) ?? ""
  return parts.slice(last.length === 2 && before.length <= 3 ? -3 : -2).join(".")
}
