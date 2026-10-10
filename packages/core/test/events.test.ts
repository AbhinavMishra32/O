/**
 * The live half of the event log: pushing events to a user's open streams,
 * remembering replies still being written, and following the stream.
 */
import { EventType } from "@ag-ui/core"
import type { StreamEvent } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = createTestCore()
  const agent = await core.agents.create("alice", { name: "Researcher" })
  const chat = core.chats.create("alice", agent.id)
  const run = core.runs.enqueue("alice", chat.id, "hi", "client-1")
  return { core, chatId: chat.id, runId: run.id }
}

function typesOf(events: StreamEvent[]): string[] {
  const types: string[] = []
  for (const event of events) {
    types.push(event.type)
  }
  return types
}

/** Reads `count` events from a followed stream, then stops following. */
async function take(stream: AsyncIterable<StreamEvent>, count: number): Promise<StreamEvent[]> {
  const taken: StreamEvent[] = []
  for await (const event of stream) {
    taken.push(event)
    if (taken.length === count) {
      break
    }
  }
  return taken
}

describe("pushing events", () => {
  it("pushes saved and live events to the user's listeners, in order", async () => {
    const { core, chatId, runId } = await setup()
    const heard: StreamEvent[] = []
    core.events.subscribe("alice", (event) => heard.push(event))

    core.events.live("alice", chatId, runId, {
      type: EventType.TEXT_MESSAGE_START,
      messageId: "a1",
      role: "assistant",
    })
    core.events.save("alice", chatId, runId, {
      type: "message.completed",
      message: { id: "a1", role: "assistant", content: "Hello!" },
    })

    expect(typesOf(heard)).toEqual([EventType.TEXT_MESSAGE_START, "message.completed"])
    expect(heard[0]).toMatchObject({ chatId, runId, messageId: "a1" })
  })

  it("never pushes one user's events to another user", async () => {
    const { core, chatId, runId } = await setup()
    const bobHeard: StreamEvent[] = []
    core.events.subscribe("bob", (event) => bobHeard.push(event))

    core.events.live("alice", chatId, runId, {
      type: EventType.TEXT_MESSAGE_START,
      messageId: "a1",
      role: "assistant",
    })
    core.runs.enqueue("alice", chatId, "another", "client-2")

    expect(bobHeard).toEqual([])
  })

  it("stops pushing once you stop listening", async () => {
    const { core, chatId, runId } = await setup()
    const heard: StreamEvent[] = []
    const stopListening = core.events.subscribe("alice", (event) => heard.push(event))

    stopListening()
    core.events.live("alice", chatId, runId, {
      type: EventType.TEXT_MESSAGE_START,
      messageId: "a1",
      role: "assistant",
    })

    expect(heard).toEqual([])
  })

  it("keeps going when one listener breaks", async () => {
    const { core, chatId, runId } = await setup()
    const heard: StreamEvent[] = []
    core.events.subscribe("alice", () => {
      throw new Error("this device's connection is gone")
    })
    core.events.subscribe("alice", (event) => heard.push(event))

    core.events.live("alice", chatId, runId, {
      type: EventType.TEXT_MESSAGE_START,
      messageId: "a1",
      role: "assistant",
    })

    expect(heard).toHaveLength(1)
  })
})

describe("replies still being written", () => {
  it("remembers the blocks still being written, and forgets each one once it's saved", async () => {
    const { core, chatId, runId } = await setup()

    // The thinking finished and was saved; the text is still coming.
    core.events.live("alice", chatId, runId, {
      type: EventType.REASONING_MESSAGE_START,
      messageId: "r1",
      role: "reasoning",
    })
    core.events.live("alice", chatId, runId, {
      type: EventType.REASONING_MESSAGE_CONTENT,
      messageId: "r1",
      delta: "Hmm.",
    })
    core.events.live("alice", chatId, runId, { type: EventType.REASONING_MESSAGE_END, messageId: "r1" })
    core.events.save("alice", chatId, runId, {
      type: "message.completed",
      message: { id: "r1", role: "reasoning", content: "Hmm." },
    })
    core.events.live("alice", chatId, runId, {
      type: EventType.TEXT_MESSAGE_START,
      messageId: "a1",
      role: "assistant",
    })
    core.events.live("alice", chatId, runId, {
      type: EventType.TEXT_MESSAGE_CONTENT,
      messageId: "a1",
      delta: "Hel",
    })

    // Only the text's events: the thinking is already a saved message.
    const soFar = core.events.liveSoFar("alice")
    expect(typesOf(soFar)).toEqual([EventType.TEXT_MESSAGE_START, EventType.TEXT_MESSAGE_CONTENT])
    expect(core.events.liveSoFar("bob")).toEqual([])

    core.events.endLive(runId)
    expect(core.events.liveSoFar("alice")).toEqual([])
  })

  it("forgets a tool call's live events once the call is saved", async () => {
    const { core, chatId, runId } = await setup()

    core.events.live("alice", chatId, runId, {
      type: EventType.TOOL_CALL_START,
      toolCallId: "t1",
      toolCallName: "memory",
      parentMessageId: "a1",
    })
    core.events.live("alice", chatId, runId, {
      type: EventType.TOOL_CALL_ARGS,
      toolCallId: "t1",
      delta: "{}",
    })
    core.events.live("alice", chatId, runId, { type: EventType.TOOL_CALL_END, toolCallId: "t1" })
    expect(core.events.liveSoFar("alice")).toHaveLength(3)

    core.events.save("alice", chatId, runId, {
      type: "message.completed",
      message: {
        id: "a1",
        role: "assistant",
        toolCalls: [{ id: "t1", type: "function", function: { name: "memory", arguments: "{}" } }],
      },
    })
    expect(core.events.liveSoFar("alice")).toEqual([])
  })
})

describe("following the stream", () => {
  it("sends what you missed, then what's being written, then everything new", async () => {
    const { core, chatId, runId } = await setup()
    // Before connecting: the saved message.completed + run.queued (ids 1, 2), and a reply under way.
    core.events.live("alice", chatId, runId, {
      type: EventType.TEXT_MESSAGE_START,
      messageId: "a1",
      role: "assistant",
    })

    const following = take(core.events.follow("alice", 1, new AbortController().signal), 3)
    // After connecting: one more word.
    await Promise.resolve()
    core.events.live("alice", chatId, runId, {
      type: EventType.TEXT_MESSAGE_CONTENT,
      messageId: "a1",
      delta: "Hi",
    })

    const events = await following
    expect(typesOf(events)).toEqual([
      "run.queued",
      EventType.TEXT_MESSAGE_START,
      EventType.TEXT_MESSAGE_CONTENT,
    ])
  })

  it("stops when the connection closes", async () => {
    const { core } = await setup()
    const closed = new AbortController()

    const following = take(core.events.follow("alice", 2, closed.signal), 10)
    await Promise.resolve()
    closed.abort()

    expect(await following).toEqual([])
  })
})
