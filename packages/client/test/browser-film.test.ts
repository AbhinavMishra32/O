/**
 * The film of the agent in the browser: what's shown when, how the camera and the cursor get there, and what a run of
 * steps is called when it's folded (screens/chat/film/, Touches.tsx, browser-step.tsx).
 */
import type { BrowserTouch } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { browsed } from "../src/screens/chat/browser-step.tsx"
import { held } from "../src/screens/chat/film/FilmStage.tsx"
import { picturesBy, placeTabs } from "../src/screens/chat/film/FilmTabs.tsx"
import { CAMERA, settle, springPath } from "../src/screens/chat/film/motion.ts"
import { onlyWhatsHere } from "../src/screens/chat/film/page-files.ts"
import { filmOf, lineAt } from "../src/screens/chat/film/timeline.ts"
import { mainOf, numbersOf, siteOf, visitsOf } from "../src/screens/chat/film/visits.ts"
import { whatItDid } from "../src/screens/chat/Touches.tsx"

const PAGE = { width: 1280, height: 800 }

function shot(html: string, y = 0) {
  return { html, url: `https://${html}.com/`, ...PAGE, scroll: { x: 0, y }, fields: [], scrolled: [] }
}

function click(id: number, x: number, y: number, more: Partial<BrowserTouch> = {}): BrowserTouch {
  return {
    id,
    kind: "click",
    name: "Save",
    site: "a.com",
    at: { x, y, width: 120, height: 40 },
    shot: shot("a"),
    ...more,
  }
}

describe("played back", () => {
  it("shows the whole page first, goes in close, presses, and ends with the whole page", () => {
    const film = filmOf([click(1, 600, 300)])
    const press = film.presses[0]?.at ?? 0
    const close = film.camera.find(({ zoom }) => zoom > 1.3)
    expect(film.camera[0]?.zoom).toBe(1)
    expect(close?.at).toBeGreaterThan(300)
    expect(press).toBeGreaterThan(close?.at ?? 0)
    expect(film.camera.at(-1)?.zoom).toBe(1)
    expect(film.length).toBeGreaterThan(press)
  })

  it("does one thing after another, each in its own time", () => {
    const { scenes } = filmOf([click(1, 100, 100), click(2, 900, 500), click(3, 100, 700)])
    expect(scenes).toHaveLength(3)
    for (const [index, { at, end }] of scenes.entries()) {
      expect(end).toBeGreaterThan(at)
      expect(at).toBeGreaterThanOrEqual(scenes[index - 1]?.end ?? 0)
    }
  })

  it("scrolls the page to where the agent did", () => {
    const { scrolls } = filmOf([click(1, 100, 100), click(2, 100, 400, { shot: shot("a", 1_400) })])
    expect(scrolls.some(({ from, to, ms }) => from === 0 && to === 1_400 && ms > 0)).toBe(true)
  })

  it("types an address only in a new tab", () => {
    const go: BrowserTouch = { id: 1, kind: "go", site: "", text: "https://a.com/x", fresh: true }
    expect(filmOf([go]).notes.map(({ text }) => text)).toEqual(["a.com/x"])
    expect(filmOf([{ ...go, fresh: false }]).notes).toEqual([])
  })
})

describe("live", () => {
  it("turns to a new touch the moment it comes, when nothing else is going on", () => {
    const film = filmOf([click(1, 100, 100), click(2, 900, 500)], [{ at: 0 }, { at: 2_600 }])
    expect(film.scenes[1]?.at).toBe(2_600)
    expect(film.cursor.some(({ at, x }) => at === 2_600 && x > 850)).toBe(true)
  })

  it("shows every one of a burst, each for a moment, and hurries to catch up", () => {
    const touches = Array.from({ length: 8 }, (_, index) => click(index + 1, index * 100, 300))
    const { scenes, presses } = filmOf(
      touches,
      touches.map((_, index) => ({ at: index * 100 })),
    )
    const turns = scenes.slice(1).map(({ at }, index) => at - (scenes[index]?.at ?? 0))
    expect(Math.min(...turns)).toBeGreaterThan(450)
    expect(turns.at(-1)).toBeLessThan(turns[0] ?? 0)
    // Each is pressed before the next one's turn.
    expect(presses).toHaveLength(8)
  })

  it("shows a page only once it has come, and long enough to be seen", () => {
    // biome-ignore lint/suspicious/noThenProperty: it's what a touch calls the page it came to.
    const go: BrowserTouch = { id: 1, kind: "go", site: "a.com", text: "https://a.com/", then: shot("a") }
    const film = filmOf([go, click(2, 100, 100)], [{ at: 0, after: 2_000 }, { at: 2_050 }])
    expect(film.views.find(({ shot }) => shot !== undefined)?.at).toBe(2_000)
    expect(film.scenes[1]?.at).toBeGreaterThanOrEqual(2_600)
  })

  it("keeps what has been seen as it was", () => {
    const first = [click(1, 100, 100)]
    const before = filmOf(first, [{ at: 0 }])
    const after = filmOf([...first, click(2, 900, 500)], [{ at: 0 }, { at: 900 }])
    const seen = (list: { at: number }[]) => list.filter(({ at }) => at <= 900)
    expect(seen(after.camera).slice(0, seen(before.camera).length)).toEqual(seen(before.camera))
  })

  it("stays further back the quicker the agent is", () => {
    const touches = [1, 2, 3, 4].map((id) => click(id, id * 200, 300))
    const closest = (gap: number) =>
      filmOf(
        touches,
        touches.map((_, index) => ({ at: index * gap })),
      ).camera.findLast(({ zoom }) => zoom > 1)?.zoom ?? 0
    expect(closest(300)).toBeGreaterThan(1)
    expect(closest(300)).toBeLessThan(closest(4_000) - 0.2)
  })
})

describe("the springs", () => {
  const path = springPath(
    [
      { at: 0, to: [0] },
      { at: 500, to: [100] },
      { at: 700, to: [-50] },
    ],
    4_000,
    CAMERA,
  )

  it("never jump, not even when they're sent elsewhere halfway", () => {
    let last = path.at(0)[0] ?? 0
    let step = 0
    for (let time = 8; time < 4_000; time += 8) {
      const now = path.at(time)[0] ?? 0
      // Nor does the speed: it bends.
      expect(Math.abs(now - last - step)).toBeLessThan(0.6)
      step = now - last
      last = now
    }
  })

  it("get there, and stop", () => {
    expect(path.at(3_900)[0]).toBeCloseTo(-50, 0)
    expect(path.still(3_900)).toBe(true)
    expect(path.still(800)).toBe(false)
    expect(settle(0, 500)).toBe(0)
    expect(settle(900, 500)).toBeCloseTo(1, 1)
  })
})

describe("the camera", () => {
  it("shows a whole page as a window on the wallpaper, and fills the stage up close", () => {
    const whole = held([640, 400, 0], PAGE, 700, 500, 62)
    expect(whole.left).toBeGreaterThan(10)
    expect(whole.left * 2 + PAGE.width * whole.scale).toBeCloseTo(700)
    const close = held([640, 400, 700], PAGE, 700, 500, 62)
    expect(close.left).toBeLessThan(0)
    expect(close.left + PAGE.width * close.scale).toBeGreaterThan(700)
  })
})

describe("a page's files", () => {
  it("has each picture in the one size that was kept, whatever the screen would choose", () => {
    const page = onlyWhatsHere(
      '<link rel="preload" href="https://a.com/x.css"><picture><source srcset="https://a.com/b.webp 2x"><img ' +
        'srcset="blob:here 1x, https://a.com/i?rect=0,5,20,10&amp;w=3840 2x" src="https://a.com/i"></picture>',
    )
    expect(page).toContain('srcset="blob:here"')
    expect(page).not.toContain("https:")
  })
})

describe("reading, live", () => {
  const lines = Array.from({ length: 24 }, (_, index) => ({
    x: 100,
    y: 60 + index * 28,
    width: 700,
    height: 20,
  }))
  const read: BrowserTouch = { id: 1, kind: "read", site: "a.com", words: 900, lines, shot: shot("a") }

  it("goes at its ease while the agent stays, slower and slower", () => {
    const [one] = filmOf([read], [{ at: 0 }]).reads
    if (one === undefined) throw new Error("nothing read")
    const early = lineAt(one, one.at + 1_000)
    expect(early).toBeGreaterThan(2)
    expect(lineAt(one, one.at + 5_000) - lineAt(one, one.at + 4_000)).toBeLessThan(early)
  })

  it("races through the rest once the agent goes on, from where it was", () => {
    const before = filmOf([read], [{ at: 0 }]).reads[0]
    const film = filmOf([read, click(2, 900, 500)], [{ at: 0 }, { at: 2_000 }])
    const [one] = film.reads
    if (one === undefined || before === undefined) throw new Error("nothing read")
    expect(lineAt(one, 1_500)).toBeCloseTo(lineAt(before, 1_500))
    expect(lineAt(one, 2_000)).toBeCloseTo(lineAt(before, 2_000))
    expect(lineAt(one, 2_700)).toBe(24)
    expect(film.scenes[1]?.at).toBeLessThan(2_800)
  })

  it("keeps up with an agent that goes through page after page", () => {
    const touches = Array.from({ length: 6 }, (_, index) => ({
      ...read,
      id: index + 1,
      shot: shot(`p${index}`),
    }))
    const film = filmOf(
      touches,
      touches.map((_, index) => ({ at: index * 1_000 })),
    )
    for (const [index, { at }] of film.scenes.entries()) expect(at).toBeLessThan(index * 1_000 + 500)
    for (const one of film.reads.slice(0, -1)) expect(lineAt(one, one.end)).toBe(24)
  })

  it("is finished as the answer begins", () => {
    const [one] = filmOf([read], [{ at: 0, left: 1_500 }]).reads
    if (one === undefined) throw new Error("nothing read")
    expect(lineAt(one, 2_200)).toBe(24)
  })
})

describe("the tabs", () => {
  const tab = (id: string) => ({ id, url: `https://${id}.com/`, title: id })

  it("keep the one the agent is on in view, however many there are", () => {
    const list = Array.from({ length: 15 }, (_, index) => tab(`t${index}`))
    const { shown, at } = placeTabs({ list, on: "t14" }, 600)
    expect(shown.some(({ id }) => id === "t14")).toBe(true)
    expect(at("t14")).toBeGreaterThan(0)
    expect(at("t14") + 72).toBeLessThan(600)
  })

  it("have a picture once there's one worth showing, or the one from an earlier film", () => {
    const tabs = { list: [tab("a"), tab("b")], from: "a", to: "a" }
    const picture = (length: number) => ({
      around: { jpeg: "x".repeat(length), ...PAGE, x: 0, y: 0 },
      shot: undefined,
    })
    const known = new Map([["b", "earlier"]])
    const empty = filmOf([click(1, 0, 0, { tabs, ...picture(900) })])
    expect([...picturesBy(empty, 9, known)]).toEqual([["b", "earlier"]])
    const full = filmOf([click(1, 0, 0, { tabs, ...picture(90_000) })])
    expect(picturesBy(full, 9, known).has("a")).toBe(true)
  })
})

describe("in words", () => {
  it("says what each was", () => {
    expect(whatItDid({ id: 1, kind: "read", site: "a.com", words: 1204 })).toBe("Read 1,204 words on a.com")
    expect(whatItDid(click(1, 0, 0))).toBe("Clicked Save")
  })

  it("names the sites, from either way touches were kept", () => {
    const go: BrowserTouch = { id: 2, kind: "go", site: "", text: "https://www.b.com/x" }
    const part = { type: "tool" as const, id: "t", name: "browser", status: "done" as const }
    expect(browsed([{ ...part, shown: { 1: click(1, 0, 0), 2: go } }])).toBe("browsed a.com and b.com")
    expect(browsed([{ ...part, shown: { touches: [click(1, 0, 0)] } }])).toBe("browsed a.com")
    expect(browsed([part])).toBe("used the browser")
  })
})

describe("what's left once it's over", () => {
  const full = "x".repeat(30_000)
  const on = (host: string) => ({ ...shot("a"), url: `https://${host}/page` })
  const around = { jpeg: full, ...PAGE, x: 0, y: 0 }
  const picture = { jpeg: "small", width: 120, height: 40 }
  const box = { x: 0, y: 0, width: 120, height: 40 }
  const used = (id: number, host: string, name: string) =>
    click(id, 600, 300, { name, site: host, shot: on(host), around, picture, box })

  it("puts the parts and languages of a website together", () => {
    const site = (host: string) => siteOf(click(1, 0, 0, { shot: on(host) }))
    expect(site("ja.wikipedia.org")).toBe("wikipedia.org")
    expect(site("www.bbc.co.uk")).toBe("bbc.co.uk")
    expect(site("127.0.0.1:4000")).toBe("127.0.0.1:4000")
    expect(siteOf({ id: 1, kind: "go", site: "", text: "nowhere" })).toBe("")
  })

  it("shows each website with what was used there, and not a notice closed", () => {
    const touches = [
      used(1, "en.a.com", "Learn more"),
      used(2, "de.a.com", "Accept all cookies"),
      used(3, "b.com", "Buy"),
    ]
    const visits = visitsOf(touches, filmOf(touches))
    expect(visits.map(({ site, did }) => [site, did])).toEqual([
      ["a.com", "Clicked Learn more"],
      ["b.com", "Clicked Buy"],
    ])
    expect(visits[0]?.page).toBe(full)
    expect(visits[0]?.press?.x).toBeCloseTo(600 / 1280)
    expect(visits.map(({ last }) => last)).toEqual([false, true])
  })

  it("keeps the few with the most to show, and always the one it ended on, in the order it went", () => {
    const bare: BrowserTouch = { id: 9, kind: "go", site: "empty.com", text: "https://empty.com" }
    const seen: BrowserTouch = {
      id: 5,
      kind: "go",
      site: "e.com",
      text: "https://e.com",
      shot: on("e.com"),
      around,
    }
    const touches = [bare, used(1, "a.com", "One"), used(2, "b.com", "Two"), used(3, "c.com", "Three"), seen]
    const { main, extra } = mainOf(visitsOf(touches, filmOf(touches)), 3)
    expect(main.map(({ site }) => site)).toEqual(["a.com", "b.com", "e.com"])
    expect(extra.map(({ site }) => site)).toEqual(["empty.com", "c.com"])
  })

  it("says the trip in numbers", () => {
    const read: BrowserTouch = { id: 2, kind: "read", site: "b.com", words: 1_240 }
    expect(numbersOf([used(1, "a.com", "One"), read])).toEqual(["2 sites", "1 click", "1.2K words read"])
  })
})
