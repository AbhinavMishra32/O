import { describe, expect, it } from "vitest"
import { MAX_MESSAGE_BYTES } from "../src/chat/run-service.ts"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = await createTestCore()
  const agent = await core.agents.create("alice", { name: "Researcher" })
  const chat = await core.chats.create("alice", agent.id)
  // The runner drives the runs in 3.5; here the tests drive them directly.
  return { core, runs: core.runs, agentId: agent.id, chatId: chat.id }
}

function eventTypes(events: { type: string }[]): string[] {
  const types: string[] = []
  for (const event of events) {
    types.push(event.type)
  }
  return types
}

describe("sending a message", () => {
  it("saves your message and queues a run to answer it", async () => {
    const { core, runs, agentId, chatId } = await setup()

    const run = await runs.enqueue("alice", chatId, "What's new in AI?", "client-1")

    expect(run).toMatchObject({ chatId, agentId, status: "queued", stopReason: null, startedAt: null })
    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "What's new in AI?" },
    ])
    expect(eventTypes(await core.events.after("alice", 0))).toEqual(["message.completed", "run.queued"])
  })

  it("names a new chat after the first message, and leaves a name alone after that", async () => {
    const { core, runs, agentId, chatId } = await setup()

    await runs.enqueue("alice", chatId, "\n  What's   new in AI?\nAnd in chips?", "client-1")
    await runs.enqueue("alice", chatId, "Something else", "client-2")
    expect((await core.chats.get("alice", chatId)).title).toBe("What's new in AI?")

    const named = await core.chats.create("alice", agentId)
    await core.chats.rename("alice", named.id, "Papers")
    await runs.enqueue("alice", named.id, "Find me a paper", "client-3")
    expect((await core.chats.get("alice", named.id)).title).toBe("Papers")
  })

  it("queues the same message only once, however often it's sent", async () => {
    const { core, runs, chatId } = await setup()

    const first = await runs.enqueue("alice", chatId, "hi", "client-1")
    const retry = await runs.enqueue("alice", chatId, "hi", "client-1")

    expect(retry.id).toBe(first.id)
    expect(await core.chats.messages("alice", chatId)).toHaveLength(1)
  })

  it("checks the message", async () => {
    const { runs, chatId } = await setup()

    await expect(runs.enqueue("alice", chatId, "   ", "client-1")).rejects.toThrow("Write a message")
    await expect(
      runs.enqueue("alice", chatId, "x".repeat(MAX_MESSAGE_BYTES + 1), "client-2"),
    ).rejects.toThrow("too long")
  })

  it("moves the chat to the top of the list", async () => {
    const { core, runs, agentId, chatId } = await setup()
    const newer = await core.chats.create("alice", agentId)
    await new Promise((resolve) => setTimeout(resolve, 5))

    await runs.enqueue("alice", chatId, "hi", "client-1")

    expect((await core.chats.list("alice", agentId)).map((chat) => chat.id)).toEqual([chatId, newer.id])
  })
})

describe("the queue", () => {
  it("runs one message at a time per chat, and different chats side by side", async () => {
    const { core, runs, agentId, chatId } = await setup()
    const otherChat = await core.chats.create("alice", agentId)

    const first = await runs.enqueue("alice", chatId, "one", "client-1")
    const second = await runs.enqueue("alice", chatId, "two", "client-2")
    const elsewhere = await runs.enqueue("alice", otherChat.id, "hello", "client-3")

    // The oldest of each chat.
    expect((await runs.nextToStart()).map((run) => run.id)).toEqual([first.id, elsewhere.id])

    await runs.markRunning(first.id)
    // Chat one is busy, so "two" waits.
    expect((await runs.nextToStart()).map((run) => run.id)).toEqual([elsewhere.id])

    await runs.finish(first.id, { status: "completed", stopReason: "end_turn" })
    expect((await runs.nextToStart()).map((run) => run.id)).toEqual([second.id, elsewhere.id])
  })

  it("moves a run from queued to running to finished, recording each step", async () => {
    const { core, runs, chatId } = await setup()
    const queued = await runs.enqueue("alice", chatId, "hi", "client-1")

    const running = await runs.markRunning(queued.id)
    expect(running?.status).toBe("running")
    expect(running?.startedAt).toBeTypeOf("number")

    const finished = await runs.finish(queued.id, { status: "completed", stopReason: "end_turn" })
    expect(finished).toMatchObject({ status: "completed", stopReason: "end_turn", error: null })
    expect(finished.finishedAt).toBeTypeOf("number")

    const events = await core.events.after("alice", 0)
    expect(eventTypes(events)).toEqual(["message.completed", "run.queued", "run.started", "run.finished"])
    // The apps get the run without its owner.
    expect(events.at(-1)).toMatchObject({ run: { status: "completed" } })
    expect(events.at(-1)).not.toHaveProperty("run.userId")
  })

  it("lists your runs that haven't finished", async () => {
    const { runs, chatId } = await setup()
    const done = await runs.enqueue("alice", chatId, "one", "client-1")
    const running = await runs.enqueue("alice", chatId, "two", "client-2")
    const queued = await runs.enqueue("alice", chatId, "three", "client-3")
    await runs.markRunning(done.id)
    await runs.finish(done.id, { status: "completed", stopReason: "end_turn" })
    await runs.markRunning(running.id)

    expect(await runs.active("alice")).toMatchObject([
      { id: running.id, status: "running" },
      { id: queued.id, status: "queued" },
    ])
    expect((await runs.active("alice"))[0]).not.toHaveProperty("userId")
    expect(await runs.active("bob")).toEqual([])
  })

  it("records why a run failed", async () => {
    const { runs, chatId } = await setup()
    const run = await runs.enqueue("alice", chatId, "hi", "client-1")
    await runs.markRunning(run.id)

    const failed = await runs.finish(run.id, { status: "failed", stopReason: "error", error: "Overloaded" })

    expect(failed).toMatchObject({ status: "failed", stopReason: "error", error: "Overloaded" })
    expect((await runs.get("alice", run.id)).error).toBe("Overloaded")
  })
})

describe("the event log", () => {
  it("gives a reconnecting device only the events it missed", async () => {
    const { core, runs, chatId } = await setup()
    await runs.enqueue("alice", chatId, "one", "client-1")
    const seen = await core.events.after("alice", 0)
    const lastSeen = seen.at(-1)?.id ?? 0

    await runs.enqueue("alice", chatId, "two", "client-2")

    const missed = await core.events.after("alice", lastSeen)
    expect(eventTypes(missed)).toEqual(["message.completed", "run.queued"])
    for (const event of missed) {
      expect(event.id).toBeGreaterThan(lastSeen)
    }
  })

  it("rebuilds a chat's messages in order", async () => {
    const { core, runs, chatId } = await setup()
    const run = await runs.enqueue("alice", chatId, "hi", "client-1")
    await core.events.save("alice", chatId, run.id, {
      type: "message.completed",
      message: { id: "r1", role: "reasoning", content: "They said hi." },
    })
    await core.events.save("alice", chatId, run.id, {
      type: "message.completed",
      message: { id: "a1", role: "assistant", content: "Hello!" },
    })

    // Each message says which run it belongs to, so the apps can group a reply.
    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "hi", metadata: { runId: run.id } },
      { id: "r1", role: "reasoning", content: "They said hi.", metadata: { runId: run.id } },
      { id: "a1", role: "assistant", content: "Hello!", metadata: { runId: run.id } },
    ])
  })

  it("deletes a chat's runs and events with the chat", async () => {
    const { core, runs, chatId } = await setup()
    const run = await runs.enqueue("alice", chatId, "hi", "client-1")

    await core.chats.remove("alice", chatId)

    await expect(runs.get("alice", run.id)).rejects.toThrow("Run not found")
    expect(await core.events.after("alice", 0)).toEqual([])
  })
})

describe("privacy", () => {
  it("does not let one user send to, see or hear another user's chats", async () => {
    const { core, runs, chatId } = await setup()
    const run = await runs.enqueue("alice", chatId, "private", "client-1")

    await expect(runs.enqueue("bob", chatId, "hi", "client-2")).rejects.toThrow("Chat not found")
    await expect(runs.get("bob", run.id)).rejects.toThrow("Run not found")
    expect(await core.events.after("bob", 0)).toEqual([])
  })
})
