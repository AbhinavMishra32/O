/**
 * PiRuntime: one turn through pi, AG-UI events out.
 *
 * Uses pi's own "faux" provider: a fake model that replies with whatever the
 * test scripts, streamed in small chunks like a real one. No network.
 */
import { EventType } from "@ag-ui/core"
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
  return { id: "u1", role: "user", content: text }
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

/**
 * Builds messages from the live events the way an AG-UI client does: a START
 * adds a message, each CONTENT finds its message by id and appends the delta.
 */
function buildLive(events: RuntimeEvent[]): { id: string; role: string; content: string }[] {
  const messages: { id: string; role: string; content: string }[] = []
  for (const event of events) {
    if (event.type === EventType.TEXT_MESSAGE_START) {
      messages.push({ id: event.messageId, role: "assistant", content: "" })
    }
    if (event.type === EventType.REASONING_MESSAGE_START) {
      messages.push({ id: event.messageId, role: "reasoning", content: "" })
    }
    if (event.type === EventType.TEXT_MESSAGE_CONTENT || event.type === EventType.REASONING_MESSAGE_CONTENT) {
      const message = messages.find((candidate) => candidate.id === event.messageId)
      if (message) {
        message.content += event.delta
      }
    }
  }
  return messages
}

function completedMessages(events: RuntimeEvent[]) {
  const messages = []
  for (const event of events) {
    if (event.type === "message.completed") {
      messages.push(event.message)
    }
  }
  return messages
}

describe("PiRuntime", () => {
  it("streams the reply as an AG-UI text message, then hands over the finished message", async () => {
    faux.setResponses([fauxAssistantMessage("Hello there, how can I help?")])

    const events = await collect(runtime.run(input([userMessage("hi")]), new AbortController().signal))

    const types = events.map((event) => event.type)
    expect(types[0]).toBe(EventType.TEXT_MESSAGE_START)
    expect(types).toContain(EventType.TEXT_MESSAGE_CONTENT)
    expect(types).toContain(EventType.TEXT_MESSAGE_END)

    const [live] = buildLive(events)
    expect(live).toMatchObject({ role: "assistant", content: "Hello there, how can I help?" })
    expect(completedMessages(events)).toEqual([
      { id: live?.id, role: "assistant", content: "Hello there, how can I help?" },
    ])

    expect(events.at(-1)).toEqual({ type: "finished", stopReason: "end_turn" })
  })

  it("gives each block of the reply its own message, so the live reply matches the saved one", async () => {
    faux.setResponses([
      fauxAssistantMessage([
        fauxThinking("First idea."),
        fauxText("Part one."),
        fauxThinking("Second idea."),
        fauxText("Part two."),
      ]),
    ])

    const events = await collect(runtime.run(input([userMessage("hi")]), new AbortController().signal))

    const live = buildLive(events)
    expect(live.map((message) => [message.role, message.content])).toEqual([
      ["reasoning", "First idea."],
      ["assistant", "Part one."],
      ["reasoning", "Second idea."],
      ["assistant", "Part two."],
    ])
    expect(new Set(live.map((message) => message.id)).size).toBe(4)

    // The saved messages are the same messages: same ids, same content.
    const saved = completedMessages(events)
    expect(saved).toEqual(live)
  })

  it("ends every message it starts", async () => {
    faux.setResponses([fauxAssistantMessage([fauxThinking("Hmm."), fauxText("Hi!")])])

    const events = await collect(runtime.run(input([userMessage("hi")]), new AbortController().signal))

    const started: string[] = []
    const ended: string[] = []
    for (const event of events) {
      if (event.type === EventType.TEXT_MESSAGE_START || event.type === EventType.REASONING_MESSAGE_START) {
        started.push(event.messageId)
      }
      if (event.type === EventType.TEXT_MESSAGE_END || event.type === EventType.REASONING_MESSAGE_END) {
        ended.push(event.messageId)
      }
    }
    expect(ended).toEqual(started)
  })

  it("sends the instructions and the whole chat to the model, without old thinking", async () => {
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
      { id: "r1", role: "reasoning", content: "Simple sum." },
      { id: "a1", role: "assistant", content: "It's 4." },
      { id: "a2", role: "assistant", content: "Anything else?" },
      { id: "u2", role: "user", content: "And 3 + 3?" },
    ]
    await collect(runtime.run(input(history), new AbortController().signal))

    expect(seenByModel).toMatchObject([
      { role: "system", content: "You are a careful researcher." },
      { role: "user", content: "What's 2 + 2?" },
      // One reply, several AG-UI messages → one assistant message for the model.
      {
        role: "assistant",
        content: [
          { type: "text", text: "It's 4." },
          { type: "text", text: "Anything else?" },
        ],
      },
      { role: "user", content: "And 3 + 3?" },
    ])
    expect(seenByModel).toHaveLength(4)
  })

  it("stops when the signal is aborted, keeping and closing what was written so far", async () => {
    // Slow enough that Stop lands in the middle of the reply.
    faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1" }], tokensPerSecond: 20 })
    models.setProvider(faux.provider)
    const fullText = "one two three four five six seven eight nine ten"
    faux.setResponses([fauxAssistantMessage(fullText)])

    const stop = new AbortController()
    const events: RuntimeEvent[] = []
    for await (const event of runtime.run(input([userMessage("count")]), stop.signal)) {
      events.push(event)
      if (event.type === EventType.TEXT_MESSAGE_CONTENT) {
        stop.abort()
      }
    }

    expect(events.at(-1)).toEqual({ type: "finished", stopReason: "cancelled" })

    const [live] = buildLive(events)
    expect(live?.content.length).toBeGreaterThan(0)
    expect(live?.content.length).toBeLessThan(fullText.length)

    expect(events.some((event) => event.type === EventType.TEXT_MESSAGE_END)).toBe(true)
    expect(completedMessages(events)).toEqual([live])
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
