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
  fauxToolCall,
  type MutableModels,
} from "@earendil-works/pi-ai"
import { Type } from "typebox"
import { beforeEach, describe, expect, it } from "vitest"
import type { RunInput, RuntimeEvent } from "../src/runtime/agent-runtime.ts"
import { PiRuntime } from "../src/runtime/pi-runtime.ts"
import { createCountdownTool } from "../src/tools/countdown-tool.ts"
import type { ToolContext, ToolDef } from "../src/tools/tool.ts"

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

function input(history: Message[], tools: ToolDef<unknown>[] = []): RunInput {
  return {
    userId: "alice",
    provider: "faux",
    model: "faux-1",
    systemPrompt: "You are a careful researcher.",
    history,
    tools,
    toolContext: { userId: "alice", agentId: "agent-1", chatId: "chat-1", runId: "run-1" },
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

    await expect(collect(run)).rejects.toThrow("no-such-model isn't available any more")
  })

  it("turns an error from the model into a failure", async () => {
    faux.setResponses([fauxAssistantMessage("", { stopReason: "error", errorMessage: "Invalid request" })])

    const run = runtime.run(input([userMessage("hi")]), new AbortController().signal)

    await expect(collect(run)).rejects.toThrow("Invalid request")
  })
})

describe("PiRuntime with tools", () => {
  /** A tool that answers with what it was given, and remembers who called it. */
  function echoTool(calls: { args: unknown; context: ToolContext }[]): ToolDef<{ text: string }> {
    return {
      name: "echo",
      description: "Says the text back.",
      params: Type.Object({ text: Type.String() }),
      risk: "read",
      async run(args, context) {
        calls.push({ args, context })
        return { text: `You said: ${args.text}` }
      },
    }
  }

  it("runs a tool the model calls, streams the call, and hands over the call and its result as messages", async () => {
    const calls: { args: unknown; context: ToolContext }[] = []
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("echo", { text: "hi" }, { id: "t1" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("Done."),
    ])

    const events = await collect(
      runtime.run(
        input([userMessage("echo hi")], [echoTool(calls) as ToolDef<unknown>]),
        new AbortController().signal,
      ),
    )

    // The tool ran once, with the model's arguments and this run's place.
    expect(calls).toHaveLength(1)
    expect(calls[0]?.args).toEqual({ text: "hi" })
    expect(calls[0]?.context).toMatchObject({
      userId: "alice",
      agentId: "agent-1",
      chatId: "chat-1",
      runId: "run-1",
    })

    // The call streamed by its id, and ended.
    const types = events.map((event) => event.type)
    expect(types).toContain(EventType.TOOL_CALL_START)
    expect(types).toContain(EventType.TOOL_CALL_END)
    const start = events.find((event) => event.type === EventType.TOOL_CALL_START)
    expect(start).toMatchObject({ toolCallId: "t1", toolCallName: "echo" })

    // Saved: the call (as an assistant message of its own), its result, then the answer.
    const completed = completedMessages(events)
    expect(completed).toMatchObject([
      {
        role: "assistant",
        toolCalls: [{ id: "t1", type: "function", function: { name: "echo", arguments: '{"text":"hi"}' } }],
      },
      { role: "tool", toolCallId: "t1", content: "You said: hi" },
      { role: "assistant", content: "Done." },
    ])
    // The call's message is the one TOOL_CALL_START named as its parent.
    expect(completed[0]?.id).toBe(
      start?.type === EventType.TOOL_CALL_START ? start.parentMessageId : undefined,
    )

    expect(events.at(-1)).toEqual({ type: "finished", stopReason: "end_turn" })
  })

  it("tells the model when a tool fails, and keeps going", async () => {
    const failing: ToolDef<unknown> = {
      name: "flaky",
      description: "Always fails.",
      params: Type.Object({}),
      risk: "read",
      async run() {
        throw new Error("The disk is full")
      },
    }
    let resultSeenByModel: unknown
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("flaky", {}, { id: "t1" }), { stopReason: "toolUse" }),
      (context) => {
        resultSeenByModel = context.messages.at(-1)
        return fauxAssistantMessage("It failed, sorry.")
      },
    ])

    const events = await collect(
      runtime.run(input([userMessage("try it")], [failing]), new AbortController().signal),
    )

    const toolResult = completedMessages(events).find((message) => message.role === "tool")
    expect(toolResult).toMatchObject({ role: "tool", toolCallId: "t1" })
    expect(toolResult?.role === "tool" ? toolResult.error : undefined).toContain("The disk is full")
    expect(resultSeenByModel).toMatchObject({ role: "toolResult", toolCallId: "t1", isError: true })
    expect(completedMessages(events).at(-1)).toMatchObject({
      role: "assistant",
      content: "It failed, sorry.",
    })
  })

  it("sends earlier tool calls and their results back to the model, in one reply", async () => {
    let seenByModel: unknown[] = []
    faux.setResponses([
      (context) => {
        seenByModel = [...context.messages]
        return fauxAssistantMessage("Sure.")
      },
    ])

    const history: Message[] = [
      userMessage("echo hi"),
      { id: "a1", role: "assistant", content: "Let me check." },
      {
        id: "a2",
        role: "assistant",
        toolCalls: [{ id: "t1", type: "function", function: { name: "echo", arguments: '{"text":"hi"}' } }],
      },
      { id: "m1", role: "tool", toolCallId: "t1", content: "You said: hi" },
      { id: "a3", role: "assistant", content: "It said hi." },
      { id: "u2", role: "user", content: "Thanks" },
    ]
    await collect(runtime.run(input(history), new AbortController().signal))

    expect(seenByModel).toMatchObject([
      { role: "system" },
      { role: "user", content: "echo hi" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Let me check." },
          { type: "toolCall", id: "t1", name: "echo", arguments: { text: "hi" } },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "t1",
        toolName: "echo",
        isError: false,
        content: [{ type: "text", text: "You said: hi" }],
      },
      { role: "assistant", content: [{ type: "text", text: "It said hi." }] },
      { role: "user", content: "Thanks" },
    ])
    expect(seenByModel).toHaveLength(6)
  })

  it("answers a tool call that was stopped before it ran, so the model can go on", async () => {
    let seenByModel: unknown[] = []
    faux.setResponses([
      (context) => {
        seenByModel = [...context.messages]
        return fauxAssistantMessage("Starting over.")
      },
    ])

    const history: Message[] = [
      userMessage("echo hi"),
      {
        id: "a1",
        role: "assistant",
        toolCalls: [{ id: "t1", type: "function", function: { name: "echo", arguments: '{"text":"hi"}' } }],
      },
      { id: "u2", role: "user", content: "Never mind" },
    ]
    await collect(runtime.run(input(history), new AbortController().signal))

    expect(seenByModel).toMatchObject([
      { role: "system" },
      { role: "user", content: "echo hi" },
      { role: "assistant", content: [{ type: "toolCall", id: "t1" }] },
      { role: "toolResult", toolCallId: "t1", toolName: "echo", isError: true },
      { role: "user", content: "Never mind" },
    ])
  })
})

describe("a tool call's words", () => {
  /** A tool that leaves its words to the model, and remembers the arguments it got. */
  function echoTool(received: unknown[]): ToolDef<unknown> {
    return {
      name: "echo",
      description: "Says the text back.",
      params: Type.Object({ text: Type.String() }),
      risk: "read",
      async run(args) {
        received.push(args)
        return { text: "done" }
      },
    }
  }

  function activityEvents(events: RuntimeEvent[]) {
    const found = []
    for (const event of events) {
      if (event.type === EventType.CUSTOM) {
        found.push(event.value)
      }
    }
    return found
  }

  beforeEach(() => {
    // Small pieces (4 characters), so the words arrive over several of them.
    faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1" }], tokenSize: { min: 1, max: 1 } })
    models.setProvider(faux.provider)
  })

  it("streams the words the model writes, from their first letters, and saves them with the call", async () => {
    const received: unknown[] = []
    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall(
          "echo",
          { activity: "Echoing your words", activity_done: "Echoed your words", text: "hi" },
          { id: "t1" },
        ),
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("Done."),
    ])

    const events = await collect(
      runtime.run(input([userMessage("echo hi")], [echoTool(received)]), new AbortController().signal),
    )

    // First: which arguments are only words (before any arrive), then the words, growing.
    const live = activityEvents(events)
    expect(live[0]).toEqual({ toolCallId: "t1", activity: "", labelKeys: ["activity", "activity_done"] })
    const written = live.slice(1).map((value) => value.activity)
    expect(written.length).toBeGreaterThan(1)
    expect(written.at(-1)).toBe("Echoing your words")
    for (let index = 1; index < written.length; index++) {
      expect(written[index]?.startsWith(written[index - 1] ?? "")).toBe(true)
    }

    // The first words go out before the call's arguments are finished.
    const firstWords = events.findIndex(
      (event) => event.type === EventType.CUSTOM && event.value.activity !== "",
    )
    const callEnd = events.findIndex((event) => event.type === EventType.TOOL_CALL_END)
    expect(firstWords).toBeLessThan(callEnd)

    // The tool only gets its own arguments.
    expect(received).toEqual([{ text: "hi" }])

    // Saved: the call without the words-arguments, the words on the message.
    expect(completedMessages(events)[0]).toMatchObject({
      role: "assistant",
      toolCalls: [{ id: "t1", function: { name: "echo", arguments: '{"text":"hi"}' } }],
      metadata: {
        toolActivity: { t1: { activity: "Echoing your words", activityDone: "Echoed your words" } },
      },
    })
  })

  it("uses a tool's own words when it has them", async () => {
    const reader: ToolDef<{ path: string }> = {
      name: "read",
      description: "Reads a document.",
      params: Type.Object({ path: Type.String() }),
      risk: "read",
      activity(args) {
        return { activity: `Reading ${args.path}`, activityDone: `Read ${args.path}` }
      },
      async run() {
        return { text: "# USER.md" }
      },
    }
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("read", { path: "USER.md" }, { id: "t1" }), {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage("Done."),
    ])

    const events = await collect(
      runtime.run(
        input([userMessage("read it")], [reader as ToolDef<unknown>]),
        new AbortController().signal,
      ),
    )

    // Its words go out as soon as its path is written, not only at the end, and never from half a path.
    expect(activityEvents(events)).toEqual([{ toolCallId: "t1", activity: "Reading USER.md" }])
    const words = events.findIndex((event) => event.type === EventType.CUSTOM)
    const end = events.findIndex((event) => event.type === EventType.TOOL_CALL_END)
    expect(words).toBeLessThan(end)
    expect(completedMessages(events)[0]).toMatchObject({
      toolCalls: [{ function: { arguments: '{"path":"USER.md"}' } }],
      metadata: { toolActivity: { t1: { activity: "Reading USER.md", activityDone: "Read USER.md" } } },
    })
  })

  it("still runs a call whose words the model skipped, just without them", async () => {
    const received: unknown[] = []
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("echo", { text: "hi" }, { id: "t1" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("Done."),
    ])

    const events = await collect(
      runtime.run(input([userMessage("echo hi")], [echoTool(received)]), new AbortController().signal),
    )

    expect(received).toEqual([{ text: "hi" }])
    const call = completedMessages(events)[0]
    expect(call).toMatchObject({ role: "assistant", toolCalls: [{ id: "t1" }] })
    expect(call?.role === "assistant" ? call.metadata : "missing").toBeUndefined()
  })
})

describe("a tool's live output, and Stop", () => {
  function outputsOf(events: RuntimeEvent[]): string[] {
    const outputs: string[] = []
    for (const event of events) {
      if (event.type === EventType.CUSTOM && event.name === "tool.output") {
        outputs.push(event.value.output)
      }
    }
    return outputs
  }

  it("streams what a running tool has so far, then saves its result", async () => {
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("countdown", { seconds: 3 }, { id: "t1" }), {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage("Done."),
    ])
    const countdown = createCountdownTool({ tickMs: 1 }) as ToolDef<unknown>

    const events = await collect(
      runtime.run(input([userMessage("count down from 3")], [countdown]), new AbortController().signal),
    )

    // The whole text so far, each time.
    expect(outputsOf(events)).toEqual(["3", "3\n2", "3\n2\n1"])
    expect(events).toContainEqual({
      type: EventType.CUSTOM,
      name: "tool.output",
      value: { toolCallId: "t1", output: "3" },
    })

    // Then the result, which is all the model reads.
    const result = completedMessages(events).find((message) => message.role === "tool")
    expect(result).toMatchObject({ toolCallId: "t1", content: "3\n2\n1\nDone: counted down from 3." })
  })

  it("saves a tool stopped by Stop as stopped, not failed", async () => {
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("countdown", { seconds: 30 }, { id: "t1" }), {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage("Never reached."),
    ])
    const countdown = createCountdownTool({ tickMs: 1000 }) as ToolDef<unknown>
    const stop = new AbortController()

    // Press Stop as soon as the countdown shows its first number.
    const events: RuntimeEvent[] = []
    try {
      for await (const event of runtime.run(
        input([userMessage("count down from 30")], [countdown]),
        stop.signal,
      )) {
        events.push(event)
        if (event.type === EventType.CUSTOM && event.name === "tool.output") {
          stop.abort()
        }
      }
    } catch {
      // After Stop, the run can end with the model's "aborted" error; the
      // Runner counts that as cancelled. Only what was saved matters here.
    }

    const result = completedMessages(events).find((message) => message.role === "tool")
    expect(result).toMatchObject({ toolCallId: "t1", content: "Stopped at 30.", metadata: { stopped: true } })
    expect(result).not.toHaveProperty("error")
  })
})
