/** The live browser's pace: in order, each thing given its time, pictures after their cause, never far behind. */
import type { BrowserPointer, BrowserViewEvent } from "@app/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MAX_LAG_MS, ViewPlayer, watchMs } from "../src/screens/chat/view-player.ts"

const frame = (jpeg: string, tab = "t1"): BrowserViewEvent => ({
  type: "frame",
  tab,
  jpeg,
  url: "",
  width: 1,
  height: 1,
})
const pointer = (kind: BrowserPointer["kind"], label = ""): BrowserPointer => ({
  type: "pointer",
  tab: "t1",
  kind,
  label,
})

describe("playing a live browser", () => {
  let shown: string[]
  let player: ViewPlayer

  beforeEach(() => {
    vi.useFakeTimers()
    shown = []
    player = new ViewPlayer((event) => {
      shown.push(event.type === "frame" ? event.jpeg : event.type === "pointer" ? event.kind : "tabs")
    })
  })
  afterEach(() => vi.useRealTimers())

  it("shows typing for as long as it takes, then Enter, then the page it led to", () => {
    const typing = pointer("type", "Ada Lovelace")
    for (const event of [frame("form"), typing, pointer("press", "Enter"), frame("thanks")]) player.add(event)
    expect(shown).toEqual(["form", "type"])
    vi.advanceTimersByTime(watchMs(typing) - 1)
    expect(shown).toEqual(["form", "type"])
    vi.advanceTimersByTime(1)
    expect(shown).toEqual(["form", "type", "press"])
    vi.advanceTimersByTime(1_000)
    expect(shown).toEqual(["form", "type", "press", "thanks"])
  })

  it("shows only the newest of a tab's waiting pictures", () => {
    player.add(pointer("click"))
    for (const event of [frame("a"), frame("b"), frame("other", "t2"), frame("c")]) player.add(event)
    vi.advanceTimersByTime(1_000)
    expect(shown).toEqual(["click", "b", "other", "c"])
  })

  it("hurries when it's behind", () => {
    for (let i = 0; i < 60; i++) player.add(pointer("click"))
    vi.advanceTimersByTime(MAX_LAG_MS + 60 * 130)
    expect(shown).toHaveLength(60)
  })

  it("shows nothing more once stopped", () => {
    player.add(pointer("click"))
    player.add(frame("late"))
    player.stop()
    vi.advanceTimersByTime(5_000)
    expect(shown).toEqual(["click"])
  })
})
