/** The files of pages agents used: kept once for a chat, only for its owner, and gone with it. */
import { describe, expect, it } from "vitest"
import { createBrowserTool } from "../src/tools/browser-tool.ts"
import type { CloudComputer } from "../src/tools/cloud-computer.ts"
import { createTestCore } from "./helpers.ts"

const PIECE = { piece: "a".repeat(32), type: "text/css", data: Buffer.from("h1 {}").toString("base64") }

async function setup() {
  const core = await createTestCore()
  const agent = await core.agents.create("alice", { name: "Researcher" })
  const chat = await core.chats.create("alice", agent.id)
  return { core, chat }
}

describe("the files of pages", () => {
  it("are kept once, and only read by whose chat it is", async () => {
    const { core, chat } = await setup()
    await core.films.save(chat.id, PIECE)
    await core.films.save(chat.id, PIECE)
    const found = await core.films.load("alice", chat.id, PIECE.piece)
    expect(found).toMatchObject({ type: "text/css", gzip: false })
    expect(Buffer.from(found?.data ?? []).toString()).toBe("h1 {}")
    expect(await core.films.load("bob", chat.id, PIECE.piece)).toBeNull()
  })

  it("are only what pages are made of", async () => {
    const { core, chat } = await setup()
    await core.films.save(chat.id, { ...PIECE, type: "text/javascript" })
    await core.films.save(chat.id, { ...PIECE, piece: "../x" })
    expect(await core.films.load("alice", chat.id, PIECE.piece)).toBeNull()
  })

  it("go with the chat", async () => {
    const { core, chat } = await setup()
    await core.films.save(chat.id, PIECE)
    await core.chats.remove("alice", chat.id)
    expect(await core.films.load("alice", chat.id, PIECE.piece)).toBeNull()
  })

  it("are there before the touch that shows them, and never in the message", async () => {
    const touch = { id: 1, kind: "click", site: "a.com" }
    const computer = {
      async request(_context: unknown, _method: string, _params: unknown, chunk: (data: string) => void) {
        chunk(JSON.stringify(PIECE))
        chunk(JSON.stringify(touch))
        return { content: [] }
      },
    } as unknown as CloudComputer
    const order: string[] = []
    const tool = createBrowserTool(computer, true, async (_chatId, { piece }) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      order.push(piece)
    })
    const result = await tool.run(
      { title: "Looking", code: "" },
      {
        userId: "alice",
        agentId: "a",
        chatId: "c",
        runId: "r",
        signal: new AbortController().signal,
        progress: () => {},
        show: (key) => order.push(key),
      },
    )
    expect(order).toEqual([PIECE.piece, "1"])
    expect(result.shown).toEqual({ "1": touch })
  })
})
