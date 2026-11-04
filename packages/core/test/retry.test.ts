/** Asking a busy model again (runtime/retry.ts), with a scripted provider and no real waiting. */
import type { StreamFn } from "@earendil-works/pi-agent-core"
import {
  type AssistantMessageEvent,
  createAssistantMessageEventStream,
  fauxAssistantMessage,
} from "@earendil-works/pi-ai"
import { describe, expect, it } from "vitest"
import { isTransient, RETRY_WAITS_MS, waitBefore, withRetries } from "../src/runtime/retry.ts"

const model = { id: "m", api: "faux", provider: "faux" } as unknown as Parameters<StreamFn>[0]

function failing(errorMessage: string): AssistantMessageEvent {
  return {
    type: "error",
    reason: "error",
    error: { ...fauxAssistantMessage(""), stopReason: "error", errorMessage },
  }
}

const reply: AssistantMessageEvent[] = [
  { type: "text_delta", contentIndex: 0, delta: "Hi", partial: fauxAssistantMessage("Hi") },
  { type: "done", reason: "stop", message: fauxAssistantMessage("Hi") },
]

/** A provider that answers each request with the next script; asks with retries and returns what came out. */
async function ask(scripts: AssistantMessageEvent[][]) {
  let requests = 0
  const waits: number[] = []
  const provider: StreamFn = async () => {
    const stream = createAssistantMessageEventStream()
    for (const event of scripts[requests++] ?? []) {
      stream.push(event)
    }
    stream.end()
    return stream
  }
  const asked = withRetries(provider, async (ms) => {
    waits.push(ms)
  })
  const types: string[] = []
  for await (const event of await asked(model, { messages: [] } as never, {})) {
    types.push(event.type)
  }
  return { requests, waits, types }
}

describe("withRetries", () => {
  it("asks again until the provider answers, and shows only the answer", async () => {
    const result = await ask([[failing("Overloaded")], [failing("503 Service Unavailable")], reply])

    expect(result).toEqual({ requests: 3, waits: [2_000, 8_000], types: ["text_delta", "done"] })
  })

  it("gives up after its last try, with the reason", async () => {
    const result = await ask(Array.from({ length: 9 }, () => [failing("Overloaded")]))

    expect(result).toEqual({ requests: 4, waits: RETRY_WAITS_MS, types: ["error"] })
  })

  it("doesn't ask again for something that will fail the same way", async () => {
    expect((await ask([[failing("Invalid API key")], reply])).requests).toBe(1)
  })

  it("never repeats a reply that was already showing", async () => {
    const first = reply[0] as AssistantMessageEvent
    const result = await ask([[first, failing("Overloaded")], reply])

    expect(result).toEqual({ requests: 1, waits: [], types: ["text_delta", "error"] })
  })
})

describe("isTransient", () => {
  it("knows a busy provider from an empty account", () => {
    expect(isTransient("429 Too Many Requests")).toBe(true)
    expect(isTransient("fetch failed")).toBe(true)
    expect(isTransient("429: you exceeded your current quota, check your billing")).toBe(false)
  })
})

describe("waitBefore", () => {
  it("waits out a rate limit that says when it resets, but not for ever", () => {
    const now = Date.parse("2026-11-15T07:43:00Z")

    expect(waitBefore("Rate limit. Resets at: 2026-11-15 07:43:30 UTC", 0, now)).toBe(31_000)
    expect(waitBefore("Rate limit. Resets at: 2026-11-15 09:00:00 UTC", 0, now)).toBe(90_000)
  })
})
