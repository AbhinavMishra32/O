/**
 * The runner: queued runs in, answered (or stopped, or failed) runs out.
 *
 * The agent loop is the real PiRuntime, talking to pi's "faux" provider: a
 * fake model that streams scripted replies. No network.
 */
import { EventType } from "@ag-ui/core"
import { schema } from "@app/db"
import { BY_YOU, type CoreDocsPart, type Memory } from "@app/memory"
import type { RunInfo, StreamEvent } from "@app/protocol"
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai"
import { eq } from "drizzle-orm"
import { Type } from "typebox"
import { describe, expect, it } from "vitest"
import { MAX_GOING_ON } from "../src/chat/run-service.ts"
import { Runner } from "../src/chat/runner.ts"
import type { Core } from "../src/index.ts"
import { createMemory, DEFAULT_MEMORY_CONFIG } from "../src/memory/create-memory.ts"
import type { AgentRuntime } from "../src/runtime/agent-runtime.ts"
import { PiRuntime } from "../src/runtime/pi-runtime.ts"
import { createMemoryTool } from "../src/tools/memory-tool.ts"
import type { ToolDef } from "../src/tools/tool.ts"
import { createTestCore } from "./helpers.ts"

/** A core whose runner talks to a fake model, and an agent set up to use it. */
async function setup(
  options: {
    tokensPerSecond?: number
    tools?: ToolDef<unknown>[]
    memory?: boolean
    runtime?: AgentRuntime
  } = {},
) {
  const core = await createTestCore()

  // Memory, as createCore sets it up: the parts, and the memory tool.
  let memory: Memory | undefined
  const tools = options.tools ?? []
  if (options.memory) {
    memory = createMemory(core.db, DEFAULT_MEMORY_CONFIG)
    tools.push(createMemoryTool(memory.coreDocs as CoreDocsPart))
  }

  const models = createModels()
  const faux = fauxProvider({
    provider: "faux",
    models: [{ id: "faux-1" }],
    tokensPerSecond: options.tokensPerSecond,
  })
  models.setProvider(faux.provider)
  const runtime = new PiRuntime({ forUser: () => models })
  const runner = new Runner({
    runs: core.runs,
    events: core.events,
    agents: core.agents,
    queue: core.queue,
    jobs: core.jobs,
    runtime: options.runtime ?? runtime,
    tools,
    memory,
  })

  const agent = await core.agents.create("alice", { name: "Researcher", instructions: "Be brief." })
  // The fake model isn't one of Alice's connected providers, so it's set directly.
  await core.db
    .update(schema.agent)
    .set({ provider: "faux", model: "faux-1" })
    .where(eq(schema.agent.id, agent.id))
  const chat = await core.chats.create("alice", agent.id)

  return { core, runner, faux, memory, agentId: agent.id, chatId: chat.id }
}

/** Sends a message to a chat that's free, and returns its run. */
async function sendRun(runner: Runner, ...message: Parameters<Runner["send"]>): Promise<RunInfo> {
  const sent = await runner.send(...message)
  if (!("run" in sent)) {
    throw new Error("The chat was busy, so the message waits instead.")
  }
  return sent.run
}

/** Resolves when the run finishes, with how it ended. Call before sending. */
function whenFinished(core: Core, userId: string): Promise<RunInfo> {
  return new Promise((resolve) => {
    const stopListening = core.events.subscribe(userId, (event) => {
      if (event.type === "run.finished") {
        stopListening()
        resolve(event.run)
      }
    })
  })
}

/** Every event the user's devices would receive, from now on. */
function recordEvents(core: Core, userId: string): StreamEvent[] {
  const recorded: StreamEvent[] = []
  core.events.subscribe(userId, (event) => recorded.push(event))
  return recorded
}

describe("answering a message", () => {
  it("runs the tools the agent calls, and saves each call and its result in the chat", async () => {
    const clock: ToolDef<unknown> = {
      name: "clock",
      description: "The time.",
      params: Type.Object({}),
      risk: "read",
      async run() {
        return { text: "It's 9:00." }
      },
    }
    const { core, runner, faux, chatId } = await setup({ tools: [clock] })
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("clock", {}, { id: "t1" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("It's nine."),
    ])
    const finished = whenFinished(core, "alice")

    await runner.send("alice", chatId, "what time is it?", "client-1")
    const run = await finished

    expect(run).toMatchObject({ status: "completed", stopReason: "end_turn" })
    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "what time is it?" },
      { role: "assistant", toolCalls: [{ id: "t1", function: { name: "clock" } }] },
      { role: "tool", toolCallId: "t1", content: "It's 9:00." },
      { role: "assistant", content: "It's nine." },
    ])
  })

  it("streams the reply live, saves it, and completes the run", async () => {
    const { core, runner, faux, chatId } = await setup()
    faux.setResponses([fauxAssistantMessage("Hello!")])
    const recorded = recordEvents(core, "alice")
    const finished = whenFinished(core, "alice")

    await runner.send("alice", chatId, "hi", "client-1")
    const run = await finished

    expect(run).toMatchObject({ status: "completed", stopReason: "end_turn", error: null })
    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "hi" },
      { role: "assistant", content: "Hello!" },
    ])

    const types = recorded.map((event) => event.type)
    expect(types[0]).toBe("message.completed")
    expect(types).toContain("run.started")
    expect(types).toContain(EventType.TEXT_MESSAGE_CONTENT)
    expect(types.at(-1)).toBe("run.finished")
  })

  it("gives the model the agent's instructions and the whole chat", async () => {
    const { core, runner, faux, chatId } = await setup()
    let seenByModel: unknown[] = []
    faux.setResponses([
      fauxAssistantMessage("Four."),
      (context) => {
        seenByModel = [...context.messages]
        return fauxAssistantMessage("Six.")
      },
    ])

    let finished = whenFinished(core, "alice")
    await runner.send("alice", chatId, "2 + 2?", "client-1")
    await finished
    finished = whenFinished(core, "alice")
    await runner.send("alice", chatId, "3 + 3?", "client-2")
    await finished

    expect(seenByModel).toMatchObject([
      { role: "system", content: "Be brief." },
      { role: "user", content: "2 + 2?" },
      { role: "assistant", content: [{ type: "text", text: "Four." }] },
      { role: "user", content: "3 + 3?" },
    ])
  })

  it("answers one message at a time per chat, in order", async () => {
    const { core, runner, faux, chatId } = await setup({ tokensPerSecond: 20 })
    let seenBySecondTurn: unknown[] = []
    faux.setResponses([
      fauxAssistantMessage("First answer."),
      (context) => {
        seenBySecondTurn = [...context.messages]
        return fauxAssistantMessage("Second answer.")
      },
    ])

    const first = await sendRun(runner, "alice", chatId, "one", "client-1")
    const second = await runner.send("alice", chatId, "two", "client-2", "follow_up")
    expect((await core.runs.get("alice", first.id)).status).toBe("running")
    expect(second).toMatchObject({ queued: { text: "two", delivery: "follow_up" } })

    await whenQuiet(core, chatId)

    // "two" was sent while "one" was being answered: it waited, then got a turn of its own.
    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "one" },
      { role: "assistant", content: "First answer." },
      { role: "user", content: "two" },
      { role: "assistant", content: "Second answer." },
    ])
    expect(seenBySecondTurn).toMatchObject([
      { role: "system" },
      { role: "user", content: "one" },
      { role: "assistant", content: [{ type: "text", text: "First answer." }] },
      { role: "user", content: "two" },
    ])
  })

  it("works on different chats at the same time", async () => {
    const { core, runner, faux, agentId, chatId } = await setup({ tokensPerSecond: 50 })
    const otherChat = await core.chats.create("alice", agentId)
    faux.setResponses([
      fauxAssistantMessage("one two three four"),
      fauxAssistantMessage("five six seven eight"),
    ])

    const first = await sendRun(runner, "alice", chatId, "count", "client-1")
    const second = await sendRun(runner, "alice", otherChat.id, "count more", "client-2")

    expect((await core.runs.get("alice", first.id)).status).toBe("running")
    expect((await core.runs.get("alice", second.id)).status).toBe("running")
    await whenRunFinished(core, first.id)
    await whenRunFinished(core, second.id)
  })
})

describe("Stop", () => {
  it("stops a reply mid-way and keeps what was written", async () => {
    const { core, runner, faux, chatId } = await setup({ tokensPerSecond: 20 })
    const fullText = "one two three four five six seven eight nine ten"
    faux.setResponses([fauxAssistantMessage(fullText)])
    const finished = whenFinished(core, "alice")

    const run = await sendRun(runner, "alice", chatId, "count", "client-1")
    const stopOnFirstWord = core.events.subscribe("alice", async (event) => {
      if (event.type === EventType.TEXT_MESSAGE_CONTENT) {
        stopOnFirstWord()
        await runner.cancel("alice", run.id)
      }
    })

    expect(await finished).toMatchObject({ status: "cancelled", stopReason: "cancelled" })
    const reply = (await core.chats.messages("alice", chatId))[1]
    expect(reply?.role).toBe("assistant")
    expect(reply?.content?.length).toBeGreaterThan(0)
    expect(reply?.content?.length).toBeLessThan(fullText.length)
  })

  it("cancels a run that hasn't started", async () => {
    const { core, runner, faux, chatId } = await setup()
    const queued = await core.runs.enqueue("alice", chatId, "one", "client-1")

    await runner.cancel("alice", queued.id)
    await runner.start()

    expect(await core.runs.get("alice", queued.id)).toMatchObject({ status: "cancelled", startedAt: null })
    expect(faux.state.callCount).toBe(0)
  })

  it("gives back the messages that were still waiting", async () => {
    const { core, runner, faux, chatId } = await setup({ tokensPerSecond: 20 })
    faux.setResponses([fauxAssistantMessage("one two three four five six seven eight")])

    const run = await sendRun(runner, "alice", chatId, "count", "client-1")
    await runner.send("alice", chatId, "then this", "client-2", "follow_up")
    const { takenBack } = await runner.cancel("alice", run.id)

    expect(takenBack).toMatchObject([{ text: "then this" }])
    await whenQuiet(core, chatId)
    expect(faux.state.callCount).toBe(1)
    expect(await core.queue.list(chatId)).toEqual([])
  })

  it("only lets the owner stop a run", async () => {
    const { runner, faux, chatId } = await setup({ tokensPerSecond: 50 })
    faux.setResponses([fauxAssistantMessage("one two three")])
    const run = await sendRun(runner, "alice", chatId, "count", "client-1")

    await expect(runner.cancel("bob", run.id)).rejects.toThrow("Run not found")
  })
})

describe("writing while the agent works", () => {
  it("steers the reply being written: it's cut short and the message is answered in the same run", async () => {
    const { core, runner, faux, chatId } = await setup({ tokensPerSecond: 20 })
    let seen: unknown[] = []
    faux.setResponses([
      fauxAssistantMessage("one two three four five six seven eight nine ten eleven twelve"),
      (context) => {
        seen = [...context.messages]
        return fauxAssistantMessage("Letters it is.")
      },
    ])
    const recorded = recordEvents(core, "alice")
    const firstWord = new Promise<void>((resolve) => {
      core.events.subscribe("alice", (event) => {
        if (event.type === EventType.TEXT_MESSAGE_CONTENT) {
          resolve()
        }
      })
    })

    const run = await sendRun(runner, "alice", chatId, "count", "client-1")
    await firstWord
    const sent = await runner.send("alice", chatId, "letters, not numbers", "client-2")
    expect(sent).toMatchObject({ queued: { delivery: "steer" } })
    await whenQuiet(core, chatId)

    // The half-written count was never saved, and the apps were told to drop it.
    const messages = await core.chats.messages("alice", chatId)
    expect(messages).toMatchObject([
      { role: "user", content: "count" },
      { role: "user", content: "letters, not numbers" },
      { role: "assistant", content: "Letters it is." },
    ])
    expect(new Set(messages.map((message) => message.metadata?.runId))).toEqual(new Set([run.id]))
    expect(recorded.some((event) => event.type === EventType.CUSTOM && event.name === "steer.cut")).toBe(true)
    expect(seen).toMatchObject([
      { role: "system" },
      { role: "user", content: "count" },
      { role: "user", content: "letters, not numbers" },
    ])
    expect(await core.queue.list(chatId)).toEqual([])

    // The app retries the request: it's the same message, not a new one.
    const again = await runner.send("alice", chatId, "letters, not numbers", "client-2")
    expect(again).toMatchObject({ run: { id: run.id } })
    expect(await core.chats.messages("alice", chatId)).toHaveLength(3)
  })

  it("lets a running tool finish before it steers", async () => {
    let toolStarted = () => {}
    const started = new Promise<void>((resolve) => {
      toolStarted = resolve
    })
    const slow: ToolDef<unknown> = {
      name: "slow",
      description: "Takes a moment.",
      params: Type.Object({}),
      risk: "read",
      async run() {
        toolStarted()
        await new Promise((resolve) => setTimeout(resolve, 200))
        return { text: "Finished properly." }
      },
    }
    const { core, runner, faux, chatId } = await setup({ tools: [slow] })
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("slow", {}, { id: "t1" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("Both."),
    ])

    await runner.send("alice", chatId, "go", "client-1")
    await started
    await runner.send("alice", chatId, "and this", "client-2")
    await whenQuiet(core, chatId)

    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "go" },
      { role: "assistant", toolCalls: [{ id: "t1" }] },
      { role: "tool", content: "Finished properly." },
      { role: "user", content: "and this" },
      { role: "assistant", content: "Both." },
    ])
  })
})

describe("when things go wrong", () => {
  it("fails the run with the reason, then carries on with the next message", async () => {
    const { core, runner, faux, chatId } = await setup()
    faux.setResponses([
      fauxAssistantMessage("", { stopReason: "error", errorMessage: "Invalid request" }),
      fauxAssistantMessage("Better now."),
    ])

    const first = await sendRun(runner, "alice", chatId, "one", "client-1")
    await whenQuiet(core, chatId)
    const second = await sendRun(runner, "alice", chatId, "two", "client-2")
    await whenRunFinished(core, second.id)

    expect(await core.runs.get("alice", first.id)).toMatchObject({
      status: "failed",
      stopReason: "error",
      error: "Invalid request",
    })
    expect((await core.runs.get("alice", second.id)).status).toBe("completed")
  })

  it("fails clearly when the agent has no model", async () => {
    const { core, runner, agentId, chatId } = await setup()
    await core.db
      .update(schema.agent)
      .set({ provider: null, model: null })
      .where(eq(schema.agent.id, agentId))
    const finished = whenFinished(core, "alice")

    await runner.send("alice", chatId, "hi", "client-1")

    expect(await finished).toMatchObject({ status: "failed", error: expect.stringContaining("no model") })
  })

  it("after a restart, goes on with runs that were cut off and answers the ones still waiting", async () => {
    const { core, runner, faux, agentId, chatId } = await setup()
    const lastSeen: unknown[] = []
    const answer = (context: { messages: readonly unknown[] }) => {
      lastSeen.push(context.messages.at(-1))
      return fauxAssistantMessage("Answered after the restart.")
    }
    faux.setResponses([answer, answer])
    // Before the "restart": one run was running in a chat, another waiting in a second chat.
    const cutOff = await core.runs.enqueue("alice", chatId, "one", "client-1")
    await core.runs.markRunning(cutOff.id)
    const otherChat = await core.chats.create("alice", agentId)
    const waiting = await core.runs.enqueue("alice", otherChat.id, "two", "client-2")

    await runner.start()
    await whenRunFinished(core, waiting.id)

    await whenQuiet(core, chatId)

    expect(await core.runs.get("alice", cutOff.id)).toMatchObject({
      status: "failed",
      stopReason: "interrupted",
      error: expect.stringContaining("restarted"),
    })
    expect((await core.runs.get("alice", waiting.id)).status).toBe("completed")
    expect(await core.runs.latestInChat(chatId)).toMatchObject({ status: "completed" })

    // The model is told to carry on; the chat doesn't show that note.
    expect(JSON.stringify(lastSeen)).toContain("Carry on from where it stopped")
    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "one" },
      { role: "assistant", content: "Answered after the restart." },
    ])
  })

  it("stops going on by itself when a chat is cut off again and again", async () => {
    const { core, runner, faux, chatId } = await setup()
    let run = await core.runs.enqueue("alice", chatId, "one", "client-1")
    for (let time = 0; time < MAX_GOING_ON; time++) {
      await core.runs.markRunning(run.id)
      expect(await core.runs.failInterrupted()).toHaveLength(1)
      run = await core.runs.enqueueContinue("alice", chatId)
    }
    await core.runs.markRunning(run.id)

    await runner.start()

    expect(await core.runs.latestInChat(chatId)).toMatchObject({ id: run.id, stopReason: "error" })
    expect(faux.state.callCount).toBe(0)
  })

  it("starts messages that were waiting when the server went down", async () => {
    const { core, runner, faux, chatId } = await setup()
    faux.setResponses([fauxAssistantMessage("Here now.")])
    await core.queue.add("alice", chatId, "still there?", "client-1", "steer")

    await runner.start()
    await whenQuiet(core, chatId)

    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "still there?" },
      { role: "assistant", content: "Here now." },
    ])
  })

  it("goes on later, through a job, when the model is too busy to finish", async () => {
    let turns = 0
    const busyOnce: AgentRuntime = {
      async *run() {
        turns++
        if (turns === 1) {
          yield { type: "message.completed", message: { id: "a1", role: "assistant", content: "Half of" } }
          throw new Error("Overloaded")
        }
        yield { type: "message.completed", message: { id: "a2", role: "assistant", content: "the answer." } }
        yield { type: "finished", stopReason: "end_turn" }
      },
    }
    const { core, runner, chatId } = await setup({ runtime: busyOnce })
    const later: { queue: string; key: string; when: Date }[] = []
    core.jobs.at = async (queue, key, when) => {
      later.push({ queue, key, when })
    }

    const run = await sendRun(runner, "alice", chatId, "a long question", "client-1")
    await whenRunFinished(core, run.id)

    expect(await core.runs.get("alice", run.id)).toMatchObject({ stopReason: "interrupted" })
    expect(later).toMatchObject([{ queue: "go-on", key: chatId }])
    expect(later[0]?.when.getTime()).toBeGreaterThan(Date.now())

    // The job is due: what it does is what Runner told Jobs to do.
    await core.jobs.run("go-on", chatId)
    await whenQuiet(core, chatId)
    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { role: "user", content: "a long question" },
      { role: "assistant", content: "Half of" },
      { role: "assistant", content: "the answer." },
    ])

    // Due again (or late): nothing's cut off any more, so nothing happens.
    await core.jobs.run("go-on", chatId)
    expect(turns).toBe(2)
  })
})

/** Resolves when this run has finished (it may already have). */
async function whenRunFinished(core: Core, runId: string): Promise<void> {
  while (true) {
    const status = (await core.runs.get("alice", runId)).status
    if (status === "completed" || status === "failed" || status === "cancelled") {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** Resolves when the chat has nothing going and nothing waiting. */
async function whenQuiet(core: Core, chatId: string): Promise<void> {
  while ((await core.runs.activeInChat(chatId)).length > 0 || (await core.queue.list(chatId)).length > 0) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe("memory", () => {
  /** The system prompt in what the model was sent. */
  function systemPromptOf(messages: unknown[]): string {
    const first = messages[0] as { role: string; content: string }
    if (first.role !== "system") {
      return ""
    }
    return first.content
  }

  it("puts the agent's memory in its system prompt, after its instructions", async () => {
    const { core, runner, faux, memory, agentId, chatId } = await setup({ memory: true })
    const coreDocs = memory?.coreDocs as CoreDocsPart
    await coreDocs.create(
      { userId: "alice", agentId },
      "/memories/USER.md",
      "## Preferences\n- Short answers.",
      BY_YOU,
    )
    await coreDocs.create({ userId: "alice", agentId }, "/memories/PEOPLE/Sam.md", "Alice's brother.", BY_YOU)

    let seen: unknown[] = []
    faux.setResponses([
      (context) => {
        seen = [...context.messages]
        return fauxAssistantMessage("Short, as you like.")
      },
    ])
    const finished = whenFinished(core, "alice")
    await runner.send("alice", chatId, "hi", "client-1")
    await finished

    const prompt = systemPromptOf(seen)
    expect(prompt.startsWith("Be brief.\n\n## Your memory")).toBe(true)
    expect(prompt).toContain(
      '<document path="/memories/USER.md">\n## Preferences\n- Short answers.\n</document>',
    )
    // PEOPLE/ is listed, not pinned.
    expect(prompt).toContain("- /memories/PEOPLE/Sam.md")
    expect(prompt).not.toContain("Alice's brother.")
  })

  it("tells the agent its memory is empty, so it knows it can remember", async () => {
    const { core, runner, faux, chatId } = await setup({ memory: true })
    let seen: unknown[] = []
    faux.setResponses([
      (context) => {
        seen = [...context.messages]
        return fauxAssistantMessage("Hi.")
      },
    ])
    const finished = whenFinished(core, "alice")

    await runner.send("alice", chatId, "hi", "client-1")
    await finished

    expect(systemPromptOf(seen)).toContain("## Your memory\n\nNothing yet: you have no memory documents.")
  })

  it("leaves memory out of the prompt when it's off", async () => {
    const { core, runner, faux, chatId } = await setup()
    let seen: unknown[] = []
    faux.setResponses([
      (context) => {
        seen = [...context.messages]
        return fauxAssistantMessage("Hi.")
      },
    ])
    const finished = whenFinished(core, "alice")

    await runner.send("alice", chatId, "hi", "client-1")
    await finished

    expect(systemPromptOf(seen)).toBe("Be brief.")
  })

  it("saves what one agent learns, with the agent and run, and another agent knows it next time", async () => {
    const { core, runner, faux, memory, agentId, chatId } = await setup({ memory: true })
    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall(
          "memory",
          { command: "create", path: "/memories/USER.md", file_text: "## Preferences\n- Short answers." },
          { id: "t1" },
        ),
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("Noted."),
    ])
    let finished = whenFinished(core, "alice")
    await runner.send("alice", chatId, "I prefer short answers", "client-1")
    const firstRun = await finished

    // The tool call carries its words, and the document its source.
    const call = (await core.chats.messages("alice", chatId))[1]
    expect(call).toMatchObject({ metadata: { toolActivity: { t1: { activity: "Saving USER.md" } } } })
    const coreDocs = memory?.coreDocs as CoreDocsPart
    expect((await coreDocs.history({ userId: "alice", agentId }, "/memories/USER.md"))[0]).toMatchObject({
      operation: "create",
      agentId,
      runId: firstRun.id,
    })

    // Another agent, another chat: it's in that agent's system prompt.
    const other = await core.agents.create("alice", { name: "Writer" })
    await core.db
      .update(schema.agent)
      .set({ provider: "faux", model: "faux-1" })
      .where(eq(schema.agent.id, other.id))
    const otherChat = await core.chats.create("alice", other.id)
    let seen: unknown[] = []
    faux.setResponses([
      (context) => {
        seen = [...context.messages]
        return fauxAssistantMessage("Sure.")
      },
    ])
    finished = whenFinished(core, "alice")
    await runner.send("alice", otherChat.id, "write me a poem", "client-2")
    await finished

    expect(systemPromptOf(seen)).toContain("- Short answers.")
  })

  it("answers without memory when recall fails", async () => {
    const { core, runner, faux, memory, chatId } = await setup({ memory: true })
    const coreDocs = memory?.coreDocs as CoreDocsPart
    coreDocs.recall = async () => {
      throw new Error("the disk is gone")
    }
    faux.setResponses([fauxAssistantMessage("Hello anyway.")])
    const finished = whenFinished(core, "alice")

    await runner.send("alice", chatId, "hi", "client-1")
    const run = await finished

    expect(run).toMatchObject({ status: "completed" })
    expect((await core.chats.messages("alice", chatId)).at(-1)).toMatchObject({ content: "Hello anyway." })
  })
})
