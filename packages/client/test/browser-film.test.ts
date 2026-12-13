/**
 * The film of the agent in the browser: where the camera is held, how long each thing takes, and what a run of steps
 * is called when it's folded (screens/chat/TouchShot.tsx, Touches.tsx, browser-step.tsx).
 */
import type { BrowserTouch } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { paceFor } from "../src/screens/chat/BrowserScene.tsx"
import { browsed } from "../src/screens/chat/browser-step.tsx"
import { middleOf, placeTabs, tabsAt } from "../src/screens/chat/SceneTabs.tsx"
import { clockOf, whatItDid } from "../src/screens/chat/Touches.tsx"
import { frameShot, hasShape } from "../src/screens/chat/TouchShot.tsx"

function click(y: number, more: Partial<BrowserTouch> = {}): BrowserTouch {
  return {
    id: 1,
    kind: "click",
    name: "Save",
    site: "a.com",
    picture: { jpeg: "", width: 116, height: 56 },
    box: { x: 8, y: 8, width: 100, height: 40 },
    around: { jpeg: "", width: 1000, height: 560, x: 450, y, page: { url: "https://a.com/", x: 0, y: 0 } },
    ...more,
  }
}

describe("the camera", () => {
  it("comes close to the element, where the page fills the shot", () => {
    const { wide, close, seen } = frameShot(click(250), 600, 270)
    expect(close.scale).toBeGreaterThan(wide.scale)
    expect(close.left).toBeLessThanOrEqual(0)
    expect(close.top).toBeLessThanOrEqual(0)
    expect(close.left + 1000 * close.scale).toBeGreaterThanOrEqual(600)
    expect((seen?.x ?? 0) + (seen?.width ?? 0) / 2).toBeCloseTo(300)
  })

  it("shows all of the website when there's nothing to go in for", () => {
    const { whole, close, wide } = frameShot({ ...click(250), picture: undefined, box: undefined }, 600, 336)
    // A window in the middle of the stage, with the wallpaper all around it.
    expect(whole.scale).toBeLessThan(0.6)
    expect(whole.left).toBeGreaterThan(0)
    expect(whole.left * 2 + 1000 * whole.scale).toBeCloseTo(600)
    expect(close).toEqual(whole)
    expect(wide).toEqual(whole)
    expect(frameShot(click(250), 600, 336).wide).toEqual(whole)
  })

  it("goes straight on from the last thing on the same page, and all the way out for one far away", () => {
    const first = click(100)
    const next = frameShot(click(160), 600, 336, first)
    expect(next.wide.scale).toBeCloseTo(next.close.scale)
    expect(next.between?.scale).toBeGreaterThan(next.whole.scale)
    const far = click(500)
    if (far.around) far.around.x = 40
    expect(frameShot(far, 600, 336, click(20)).between?.scale).toBeCloseTo(next.whole.scale)
  })

  it("starts from the whole website on another page, or once it had gone back out", () => {
    const first = click(100)
    const back = frameShot(click(400), 600, 336, first, true)
    expect(back).toMatchObject({ continues: true, between: null, wide: back.whole })
    const elsewhere = click(400)
    if (elsewhere.around?.page) elsewhere.around.page.url = "https://b.com/"
    expect(frameShot(elsewhere, 600, 336, first)).toMatchObject({ continues: false, between: null })
  })
})

describe("the clock", () => {
  it("makes time for tabs and scrolling, and hurries at a quicker pace", () => {
    const plain = clockOf(click(100))
    const far = clockOf(click(100, { scroll: [{ jpeg: "", top: -2000, height: 800 }] }))
    const tabbed = clockOf(click(100, { tabs: { list: [], from: "a", to: "b" } }))
    expect(far.arrive).toBeGreaterThan(plain.arrive)
    expect(tabbed.arrive).toBeGreaterThan(plain.arrive)
    expect(clockOf(click(100), 0.5).all).toBeCloseTo(plain.all / 2)
    expect(paceFor(0)).toBe(1)
    expect(paceFor(6)).toBeLessThan(paceFor(3))
  })
})

describe("what's lifted off the page", () => {
  it("is only a thing with its own shape, pictured whole", () => {
    const shape = { radius: 6, plain: false, ground: "white" }
    expect(hasShape(click(1, { look: shape }))).toBe(true)
    expect(hasShape(click(1, { look: { ...shape, plain: true } }))).toBe(false)
    expect(hasShape(click(1, { look: shape, box: { x: -300, y: 8, width: 900, height: 40 } }))).toBe(false)
    expect(hasShape(click(1))).toBe(false)
  })
})

describe("an address", () => {
  it("is typed only in a new tab", () => {
    const go: BrowserTouch = {
      id: 1,
      kind: "go",
      site: "",
      text: "https://a.com/a/long/address",
      fresh: true,
    }
    expect(clockOf(go).all).toBeGreaterThan(clockOf({ ...go, fresh: false }).all + 500)
  })
})

describe("in words", () => {
  it("says what each was", () => {
    expect(whatItDid({ id: 1, kind: "read", site: "a.com", words: 1204 })).toBe("Read 1,204 words on a.com")
    expect(whatItDid(click(1))).toBe("Clicked Save")
  })

  it("names the sites, from either way touches were kept", () => {
    const go: BrowserTouch = { id: 2, kind: "go", site: "", text: "https://www.b.com/x" }
    const part = { type: "tool" as const, id: "t", name: "browser", status: "done" as const }
    expect(browsed([{ ...part, shown: { 1: click(1), 2: go } }])).toBe("browsed a.com and b.com")
    expect(browsed([{ ...part, shown: { touches: [click(1)] } }])).toBe("browsed a.com")
    expect(browsed([part])).toBe("used the browser")
  })
})

describe("the tabs", () => {
  const tab = (id: string, title = id) => ({ id, url: `https://${id}.com/`, title })
  const touch = (id: number, more: Partial<BrowserTouch> = {}): BrowserTouch => ({
    id,
    kind: "click",
    site: "a.com",
    ...more,
  })

  it("keeps the one it goes to in view, however many there are", () => {
    const list = Array.from({ length: 15 }, (_, index) => tab(`t${index}`))
    const place = placeTabs(list, ["t2", "t14"], 600)
    expect(place.shown.some(({ id }) => id === "t14")).toBe(true)
    expect(place.at("t14")).toBeGreaterThan(0)
    expect(middleOf(place.at("t14")).x).toBeLessThan(600)
  })

  it("are there from the second one on, by where they are until their name is known", () => {
    const film = [
      touch(1),
      touch(2, {
        kind: "go",
        text: "https://b.com/x",
        tabs: { list: [tab("a"), { ...tab("b"), state: "opened" }], from: "a", to: "b" },
      }),
      touch(3),
      touch(4, { tabs: { list: [tab("a"), { ...tab("b"), state: "closed" }], from: "b", to: "a" } }),
    ]
    expect(tabsAt(film, 0)).toBeNull()
    expect(tabsAt(film, 2)).toMatchObject({
      on: "b",
      list: [{ title: "a" }, { url: "https://b.com/x", title: "" }],
    })
    // Closed again: the row stays, with the one that's left.
    expect(tabsAt(film, 3)).toMatchObject({ on: "a", list: [{ id: "a" }] })
  })

  it("only take time when it goes to another", () => {
    const list = [tab("a"), tab("b")]
    expect(clockOf(touch(1, { tabs: { list, from: "a", to: "a" } })).tabs).toBe(0)
    expect(clockOf(touch(1, { tabs: { list, from: "a", to: "b" } })).tabs).toBeGreaterThan(0)
  })
})
