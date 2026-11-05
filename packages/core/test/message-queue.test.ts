/** Messages waiting for a working agent (chat/message-queue.ts). */
import type { StreamEvent } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { createTestCore } from "./helpers.ts"

async function setup() {
  const core = await createTestCore()
  const agent = await core.agents.create("alice", { name: "Researcher" })
  const chat = await core.chats.create("alice", agent.id)
  const heard: StreamEvent[] = []
  core.events.subscribe("alice", (event) => heard.push(event))
  return { core, queue: core.queue, chatId: chat.id, heard }
}

describe("MessageQueue", () => {
  it("keeps messages in order, and tells your apps each time", async () => {
    const { queue, chatId, heard } = await setup()
    await queue.add("alice", chatId, " first ", "c1", "steer")
    await queue.add("alice", chatId, "second", "c2", "follow_up")

    expect(await queue.ofChat("alice", chatId)).toMatchObject([{ text: "first" }, { text: "second" }])
    expect(heard.at(-1)).toMatchObject({
      type: "chat.queue",
      queued: [{ text: "first" }, { text: "second" }],
    })
    expect((await queue.steers(chatId)).map((record) => record.text)).toEqual(["first"])
  })

  it("takes the same message sent twice once", async () => {
    const { queue, chatId } = await setup()
    const first = await queue.add("alice", chatId, "hi", "c1", "steer")

    expect(await queue.add("alice", chatId, "hi", "c1", "steer")).toEqual(first)
    expect(await queue.list(chatId)).toHaveLength(1)
  })

  it("rings when a steer arrives, or a follow-up becomes one", async () => {
    const { queue, chatId } = await setup()
    const rung: string[] = []
    queue.onSteer((id) => rung.push(id))

    const later = await queue.add("alice", chatId, "later", "c1", "follow_up")
    expect(rung).toEqual([])
    await queue.update("alice", chatId, later.id, { delivery: "steer" })
    expect(rung).toEqual([chatId])
  })

  it("moves a delivered message into the chat, never in both places", async () => {
    const { core, queue, chatId } = await setup()
    const run = await core.runs.enqueue("alice", chatId, "go", "c1")
    await queue.add("alice", chatId, "and this", "c2", "steer")
    const [record] = await queue.steers(chatId)
    if (record === undefined) {
      throw new Error("nothing waiting")
    }

    await queue.delivered(run, record)

    expect(await queue.list(chatId)).toEqual([])
    expect(await core.chats.messages("alice", chatId)).toMatchObject([
      { content: "go" },
      { content: "and this" },
    ])
    await expect(queue.remove("alice", chatId, record.id)).rejects.toThrow("already reached")
  })

  it("keeps each user's to themselves", async () => {
    const { queue, chatId } = await setup()
    const waiting = await queue.add("alice", chatId, "mine", "c1", "follow_up")

    await expect(queue.ofChat("bob", chatId)).rejects.toThrow("Chat not found")
    await expect(queue.add("bob", chatId, "x", "c2", "steer")).rejects.toThrow("Chat not found")
    await expect(queue.update("bob", chatId, waiting.id, { text: "x" })).rejects.toThrow("Chat not found")
  })
})
