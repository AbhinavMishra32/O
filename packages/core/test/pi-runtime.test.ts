/**
 * PiRuntime: one turn through pi, our events out.
 *
 * Uses pi's own "faux" provider: a fake model that replies with whatever the
 * test scripts, streamed in small chunks like a real one. No network.
 */
import type { Message } from "@app/protocol"
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxThinking,
  type MutableModels,
} from "@earendil-works/pi-ai"
import { beforeEach, describe, expect, it } from "vitest"
import type { RunInput, RuntimeEvent } from "../src/runtime/agent-runtime.ts"
import { PiRuntime } from "../src/runtime/pi-runtime.ts"

let models: MutableModels
let faux: ReturnType<typeof fauxProvider>
let runtime: PiRuntime

beforeEach(() => {
  models = createModels()
  faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1", reasoning: true }] })
  models.setProvider(faux.provider)
  runtime = new PiRuntime({ forUser: () => models })
})

function userMessage(text: string): Message {
  return { id: "m1", role: "user", content: [{ type: "text", text }], createdAt: 1 }
}

function input(history: Message[]): RunInput {
  return {
    userId: "alice",
    provider: "faux",
    model: "faux-1",
    systemPrompt: "You are a careful researcher.",
    history,
  }
}

async function collect(events: AsyncIterable<RuntimeEvent>): Promise<RuntimeEvent[]> {
  const collected: RuntimeEvent[] = []
  for await (const event of events) {
    collected.push(event)
  }
  return collected
}

function textOf(events: RuntimeEvent[]): string {
  let text = ""
  for (const event of events) {
    if (event.type === "text.delta") {
      text += event.delta
    }
  }
  return text
}

describe("PiRuntime", () => {
  it("streams the reply word by word, then hands over the finished message", async () => {
    faux.setResponses([fauxAssistantMessage("Hello there, how can I help?")])

    const events = await collect(runtime.run(input([userMessage("hi")]), new AbortController().signal))

    expect(events[0]?.type).toBe("message.started")
    expect(textOf(events)).toBe("Hello there, how can I help?")

    const completed = events.find((event) => event.type === "message.completed")
    expect(completed).toMatchObject({
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hello there, how can I help?" }],
        provider: "faux",
        model: "faux-1",
      },
    })

    expect(events.at(-1)).toEqual({ type: "finished", stopReason: "end_turn" })
  })

  it("uses the same message id from the first word to the finished message", async () => {
    faux.setResponses([fauxAssistantMessage("Hi")])

    const events = await collect(runtime.run(input([userMessage("hi")]), new AbortController().signal))

    const ids = new Set<string>()
    for (const event of events) {
      if (event.type === "message.started" || event.type === "text.delta") {
        ids.add(event.messageId)
      }
      if (event.type === "message.completed") {
        ids.add(event.message.id)
      }
    }
    expect(ids.size).toBe(1)
  })

  it("says which block each delta belongs to, so the live reply matches the saved one", async () => {
    faux.setResponses([
      fauxAssistantMessage([
        fauxThinking("First idea."),
        fauxText("Part one."),
        fauxThinking("Second idea."),
        fauxText("Part two."),
      ]),
    ])

    const events = await collect(runtime.run(input([userMessage("hi")]), new AbortController().signal))

    // Build the reply from the deltas, the way the app does while it streams.
    const liveBlocks: { type: string; text: string }[] = []
    for (const event of events) {
      if (event.type === "text.delta" || event.type === "thinking.delta") {
        const kind = event.type === "text.delta" ? "text" : "thinking"
        const block = liveBlocks[event.blockIndex] ?? { type: kind, text: "" }
        block.text += event.delta
        liveBlocks[event.blockIndex] = block
      }
    }

    expect(liveBlocks).toEqual([
      { type: "thinking", text: "First idea." },
      { type: "text", text: "Part one." },
      { type: "thinking", text: "Second idea." },
      { type: "text", text: "Part two." },
    ])

    const completed = events.find((event) => event.type === "message.completed")
    expect(completed).toMatchObject({
      message: {
        content: [
          { type: "thinking", thinking: "First idea." },
          { type: "text", text: "Part one." },
          { type: "thinking", thinking: "Second idea." },
          { type: "text", text: "Part two." },
        ],
      },
    })
  })

  it("streams thinking separately from the text", async () => {
    faux.setResponses([fauxAssistantMessage([fauxThinking("They said hi."), fauxText("Hi!")])])

    const events = await collect(runtime.run(input([userMessage("hi")]), new AbortController().signal))

    let thinking = ""
    for (const event of events) {
      if (event.type === "thinking.delta") {
        thinking += event.delta
      }
    }
    expect(thinking).toBe("They said hi.")
    expect(textOf(events)).toBe("Hi!")

    const completed = events.find((event) => event.type === "message.completed")
    expect(completed).toMatchObject({
      message: {
        content: [
          { type: "thinking", thinking: "They said hi." },
          { type: "text", text: "Hi!" },
        ],
      },
    })
  })

  it("sends the instructions and the whole chat to the model", async () => {
    let seenByModel: unknown[] = []
    faux.setResponses([
      (context) => {
        // A copy: pi adds the reply to this same array afterwards.
        seenByModel = [...context.messages]
        return fauxAssistantMessage("Sure.")
      },
    ])

    const history: Message[] = [
      userMessage("What's 2 + 2?"),
      {
        id: "m2",
        role: "assistant",
        content: [{ type: "text", text: "4" }],
        provider: "faux",
        model: "faux-1",
        createdAt: 2,
      },
      { id: "m3", role: "user", content: [{ type: "text", text: "And 3 + 3?" }], createdAt: 3 },
    ]
    await collect(runtime.run(input(history), new AbortController().signal))

    expect(seenByModel).toMatchObject([
      { role: "system", content: "You are a careful researcher." },
      { role: "user", content: [{ type: "text", text: "What's 2 + 2?" }] },
      { role: "assistant", content: [{ type: "text", text: "4" }] },
      { role: "user", content: [{ type: "text", text: "And 3 + 3?" }] },
    ])
  })

  it("stops when the signal is aborted, keeping what was written so far", async () => {
    // Slow enough that Stop lands in the middle of the reply.
    faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1" }], tokensPerSecond: 20 })
    models.setProvider(faux.provider)
    faux.setResponses([fauxAssistantMessage("one two three four five six seven eight nine ten")])

    const stop = new AbortController()
    const events: RuntimeEvent[] = []
    for await (const event of runtime.run(input([userMessage("count")]), stop.signal)) {
      events.push(event)
      if (event.type === "text.delta") {
        stop.abort()
      }
    }

    expect(events.at(-1)).toEqual({ type: "finished", stopReason: "cancelled" })
    const written = textOf(events)
    expect(written.length).toBeGreaterThan(0)
    expect(written.length).toBeLessThan("one two three four five six seven eight nine ten".length)

    const completed = events.find((event) => event.type === "message.completed")
    expect(completed).toMatchObject({ message: { content: [{ type: "text", text: written }] } })
  })

  it("fails clearly when the model isn't available to the user", async () => {
    const run = runtime.run(
      { ...input([userMessage("hi")]), model: "no-such-model" },
      new AbortController().signal,
    )

    await expect(collect(run)).rejects.toThrow("faux/no-such-model isn't available")
  })

  it("turns an error from the model into a failure", async () => {
    faux.setResponses([fauxAssistantMessage("", { stopReason: "error", errorMessage: "Overloaded" })])

    const run = runtime.run(input([userMessage("hi")]), new AbortController().signal)

    await expect(collect(run)).rejects.toThrow("Overloaded")
  })
})
