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
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall, Type } from "@earendil-works/pi-ai"
import { eq } from "drizzle-orm"
import { describe, expect, it } from "vitest"
import { Runner } from "../src/chat/runner.ts"
import { createMemory, DEFAULT_MEMORY_CONFIG } from "../src/memory/create-memory.ts"
import { PiRuntime } from "../src/runtime/pi-runtime.ts"
import { createMemoryTool } from "../src/tools/memory-tool.ts"
import type { ToolDef } from "../src/tools/tool.ts"
import { createTestCore } from "./helpers.ts"

/** A core whose runner talks to a fake model, and an agent set up to use it. */
async function setup(
  options: { tokensPerSecond?: number; tools?: ToolDef<unknown>[]; memory?: boolean } = {},
) {
  const core = createTestCore()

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
  const runner = new Runner(core.runs, core.events, core.agents, runtime, tools, memory)

  const agent = await core.agents.create("alice", { name: "Researcher", instructions: "Be brief." })
  // The fake model isn't one of Alice's connected providers, so it's set directly.
  core.db
    .update(schema.agent)
    .set({ provider: "faux", model: "faux-1" })
    .where(eq(schema.agent.id, agent.id))
    .run()
  const chat = core.chats.create("alice", agent.id)

  return { core, runner, faux, memory, agentId: agent.id, chatId: chat.id }
}

/** Resolves when the run finishes, with how it ended. Call before sending. */
function whenFinished(core: ReturnType<typeof createTestCore>, userId: string): Promise<RunInfo> {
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
function recordEvents(core: ReturnType<typeof createTestCore>, userId: string): StreamEvent[] {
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

    runner.send("alice", chatId, "what time is it?", "client-1")
    const run = await finished

    expect(run).toMatchObject({ status: "completed", stopReason: "end_turn" })
    expect(core.chats.messages("alice", chatId)).toMatchObject([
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

    runner.send("alice", chatId, "hi", "client-1")
    const run = await finished

    expect(run).toMatchObject({ status: "completed", stopReason: "end_turn", error: null })
    expect(core.chats.messages("alice", chatId)).toMatchObject([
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
    runner.send("alice", chatId, "2 + 2?", "client-1")
    await finished
    finished = whenFinished(core, "alice")
    runner.send("alice", chatId, "3 + 3?", "client-2")
    await finished

    expect(seenByModel).toMatchObject([
      { role: "system", content: "Be brief." },
      { role: "user", content: "2 + 2?" },
      { role: "assistant", content: [{ type: "text", text: "Four." }] },
      { role: "user", content: "3 + 3?" },
    ])
  })

  it("answers one message at a time per chat, in order", async () => {
    const { core, runner, faux, chatId } = await setup()
    let seenBySecondTurn: unknown[] = []
    faux.setResponses([
      fauxAssistantMessage("First answer."),
      (context) => {
        seenBySecondTurn = [...context.messages]
        return fauxAssistantMessage("Second answer.")
      },
    ])

    const first = runner.send("alice", chatId, "one", "client-1")
    const second = runner.send("alice", chatId, "two", "client-2")
    expect(core.runs.get("alice", first.id).status).toBe("running")
    expect(core.runs.get("alice", second.id).status).toBe("queued")

    await whenRunFinished(core, second.id)

    // "two" was sent while "one" was being answered, but each run's messages stay together.
    expect(core.chats.messages("alice", chatId)).toMatchObject([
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
    const otherChat = core.chats.create("alice", agentId)
    faux.setResponses([
      fauxAssistantMessage("one two three four"),
      fauxAssistantMessage("five six seven eight"),
    ])

    const first = runner.send("alice", chatId, "count", "client-1")
    const second = runner.send("alice", otherChat.id, "count more", "client-2")

    expect(core.runs.get("alice", first.id).status).toBe("running")
    expect(core.runs.get("alice", second.id).status).toBe("running")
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

    const run = runner.send("alice", chatId, "count", "client-1")
    const stopOnFirstWord = core.events.subscribe("alice", (event) => {
      if (event.type === EventType.TEXT_MESSAGE_CONTENT) {
        stopOnFirstWord()
        runner.cancel("alice", run.id)
      }
    })

    expect(await finished).toMatchObject({ status: "cancelled", stopReason: "cancelled" })
    const reply = core.chats.messages("alice", chatId)[1]
    expect(reply?.role).toBe("assistant")
    expect(reply?.content?.length).toBeGreaterThan(0)
    expect(reply?.content?.length).toBeLessThan(fullText.length)
  })

  it("cancels a waiting message before it starts", async () => {
    const { core, runner, faux, chatId } = await setup({ tokensPerSecond: 50 })
    faux.setResponses([fauxAssistantMessage("one two three"), fauxAssistantMessage("never sent")])

    const first = runner.send("alice", chatId, "one", "client-1")
    const second = runner.send("alice", chatId, "two", "client-2")
    runner.cancel("alice", second.id)

    expect(core.runs.get("alice", second.id)).toMatchObject({ status: "cancelled", startedAt: null })
    await whenRunFinished(core, first.id)
    expect(faux.state.callCount).toBe(1)
  })

  it("only lets the owner stop a run", async () => {
    const { runner, faux, chatId } = await setup({ tokensPerSecond: 50 })
    faux.setResponses([fauxAssistantMessage("one two three")])
    const run = runner.send("alice", chatId, "count", "client-1")

    expect(() => runner.cancel("bob", run.id)).toThrow("Run not found")
  })
})

describe("when things go wrong", () => {
  it("fails the run with the reason, then carries on with the next message", async () => {
    const { core, runner, faux, chatId } = await setup()
    faux.setResponses([
      fauxAssistantMessage("", { stopReason: "error", errorMessage: "Overloaded" }),
      fauxAssistantMessage("Better now."),
    ])

    const first = runner.send("alice", chatId, "one", "client-1")
    const second = runner.send("alice", chatId, "two", "client-2")
    await whenRunFinished(core, second.id)

    expect(core.runs.get("alice", first.id)).toMatchObject({
      status: "failed",
      stopReason: "error",
      error: "Overloaded",
    })
    expect(core.runs.get("alice", second.id).status).toBe("completed")
  })

  it("fails clearly when the agent has no model", async () => {
    const { core, runner, agentId, chatId } = await setup()
    core.db
      .update(schema.agent)
      .set({ provider: null, model: null })
      .where(eq(schema.agent.id, agentId))
      .run()
    const finished = whenFinished(core, "alice")

    runner.send("alice", chatId, "hi", "client-1")

    expect(await finished).toMatchObject({ status: "failed", error: expect.stringContaining("no model") })
  })

  it("after a restart, fails runs that were cut off and answers the ones still waiting", async () => {
    const { core, runner, faux, agentId, chatId } = await setup()
    faux.setResponses([fauxAssistantMessage("Answered after the restart.")])
    // Before the "restart": one run was running in a chat, another waiting in a second chat.
    const cutOff = core.runs.enqueue("alice", chatId, "one", "client-1")
    core.runs.markRunning(cutOff.id)
    const otherChat = core.chats.create("alice", agentId)
    const waiting = core.runs.enqueue("alice", otherChat.id, "two", "client-2")

    runner.start()
    await whenRunFinished(core, waiting.id)

    expect(core.runs.get("alice", cutOff.id)).toMatchObject({
      status: "failed",
      error: expect.stringContaining("restarted"),
    })
    expect(core.runs.get("alice", waiting.id).status).toBe("completed")
  })
})

/** Resolves when this run has finished (it may already have). */
async function whenRunFinished(core: ReturnType<typeof createTestCore>, runId: string): Promise<void> {
  while (true) {
    const status = core.runs.get("alice", runId).status
    if (status === "completed" || status === "failed" || status === "cancelled") {
      return
    }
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
    coreDocs.create(
      { userId: "alice", agentId },
      "/memories/USER.md",
      "## Preferences\n- Short answers.",
      BY_YOU,
    )
    coreDocs.create({ userId: "alice", agentId }, "/memories/PEOPLE/Sam.md", "Alice's brother.", BY_YOU)

    let seen: unknown[] = []
    faux.setResponses([
      (context) => {
        seen = [...context.messages]
        return fauxAssistantMessage("Short, as you like.")
      },
    ])
    const finished = whenFinished(core, "alice")
    runner.send("alice", chatId, "hi", "client-1")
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

    runner.send("alice", chatId, "hi", "client-1")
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

    runner.send("alice", chatId, "hi", "client-1")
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
    runner.send("alice", chatId, "I prefer short answers", "client-1")
    const firstRun = await finished

    // The tool call carries its words, and the document its source.
    const call = core.chats.messages("alice", chatId)[1]
    expect(call).toMatchObject({ metadata: { toolActivity: { t1: { activity: "Saving USER.md" } } } })
    const coreDocs = memory?.coreDocs as CoreDocsPart
    expect(coreDocs.history({ userId: "alice", agentId }, "/memories/USER.md")[0]).toMatchObject({
      operation: "create",
      agentId,
      runId: firstRun.id,
    })

    // Another agent, another chat: it's in that agent's system prompt.
    const other = await core.agents.create("alice", { name: "Writer" })
    core.db
      .update(schema.agent)
      .set({ provider: "faux", model: "faux-1" })
      .where(eq(schema.agent.id, other.id))
      .run()
    const otherChat = core.chats.create("alice", other.id)
    let seen: unknown[] = []
    faux.setResponses([
      (context) => {
        seen = [...context.messages]
        return fauxAssistantMessage("Sure.")
      },
    ])
    finished = whenFinished(core, "alice")
    runner.send("alice", otherChat.id, "write me a poem", "client-2")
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

    runner.send("alice", chatId, "hi", "client-1")
    const run = await finished

    expect(run).toMatchObject({ status: "completed" })
    expect(core.chats.messages("alice", chatId).at(-1)).toMatchObject({ content: "Hello anyway." })
  })
})
