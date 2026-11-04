/** Summarizing long chats (chat/compaction.ts), with a runtime that writes a fixed summary. */
import type { Message } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { ChatCompaction, COMPACT_AT } from "../src/chat/compaction.ts"
import type { AgentRuntime, RunInput } from "../src/runtime/agent-runtime.ts"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = await createTestCore()
  const agent = await core.agents.create("alice", { name: "Researcher" })
  const chat = await core.chats.create("alice", agent.id)
  /** What the model was asked to summarize, each time. */
  const asked: string[] = []
  const runtime: AgentRuntime = {
    async *run(input: RunInput) {
      asked.push(String(input.history[0]?.content))
      const content = `Summary ${asked.length}`
      yield { type: "message.completed", message: { id: "s", role: "assistant", content } }
      yield { type: "finished", stopReason: "end_turn" }
    },
  }
  const compaction = new ChatCompaction(core.db, runtime)
  const model = {
    userId: "alice",
    provider: "faux",
    model: "faux-1",
    toolContext: { userId: "alice", agentId: agent.id, chatId: chat.id, runId: "r9" },
  }
  const read = (messages: Message[], contextWindow?: number) =>
    compaction.history(
      { chatId: chat.id, messages, model: { ...model, contextWindow } },
      new AbortController().signal,
    )
  return { read, asked }
}

/** One run's question and answer, about `size` characters. */
function run(id: string, size: number): Message[] {
  return [
    { id: `${id}-q`, role: "user", content: `question ${id}`, metadata: { runId: id } },
    {
      id: `${id}-a`,
      role: "assistant",
      content: `answer ${id} ${"x".repeat(size)}`,
      metadata: { runId: id },
    },
  ]
}

const contentsOf = (messages: Message[]) => messages.map((message) => String(message.content).slice(0, 11))

describe("ChatCompaction", () => {
  it("leaves a short chat alone", async () => {
    const { read, asked } = await setup()
    const messages = [...run("r1", 100), ...run("r2", 100)]

    expect(await read(messages)).toEqual(messages)
    expect(asked).toEqual([])
  })

  it("summarizes the older runs of a long one, and reuses that until it's long again", async () => {
    const { read, asked } = await setup()
    const messages = [...run("r1", COMPACT_AT), ...run("r2", 1_000), ...run("r3", 1_000)]

    const history = await read(messages)
    expect(history[0]?.content).toContain("Summary 1")
    expect(contentsOf(history.slice(1))).toEqual(["question r2", "answer r2 x", "question r3", "answer r3 x"])

    await read([...messages, ...run("r4", 1_000)])
    expect(asked).toHaveLength(1)

    // Long again: the new summary carries the first one, and doesn't read r1 again.
    const later = await read([...messages, ...run("r4", COMPACT_AT), ...run("r5", 10)])
    expect(later[0]?.content).toContain("Summary 2")
    expect(asked[1]).toContain("Summary 1")
    expect(asked[1]).toContain("question r2")
    expect(asked[1]).not.toContain("question r1")
  })

  it("always keeps the run being answered, however long it is", async () => {
    const { read } = await setup()
    const history = await read([...run("r1", 10), ...run("r2", COMPACT_AT * 2)])

    expect(contentsOf(history.slice(1))).toEqual(["question r2", "answer r2 x"])
  })

  it("summarizes sooner for a model with a small context", async () => {
    const { read, asked } = await setup()
    await read([...run("r1", 20_000), ...run("r2", 10)], 8_000)

    expect(asked).toHaveLength(1)
  })
})
