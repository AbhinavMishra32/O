/**
 * The hub with plain objects for connections: requests and replies, output
 * as it comes, Stop, timeouts, computers going away, and whose computer is
 * whose.
 */
import type { ComputerHello, ServerToComputer } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { CLOSE_REPLACED, ComputerHub, ComputerRequestError } from "../src/computers/hub.ts"

const HELLO: ComputerHello = {
  type: "hello",
  protocol: 1,
  os: "linux",
  arch: "x64",
  hostname: "cloud",
  home: "/workspace",
  capabilities: ["shell", "files"],
}

const ALICE_CLOUD = { computerId: "c1", userId: "alice" }

/** A connection that records what the hub sends it. */
function fakeLink() {
  const sent: ServerToComputer[] = []
  const closed: number[] = []
  return {
    sent,
    closed,
    link: {
      send: (message: ServerToComputer) => sent.push(message),
      close: (code: number) => closed.push(code),
    },
  }
}

function attachAlice() {
  const hub = new ComputerHub()
  const line = fakeLink()
  const computer = hub.attach(ALICE_CLOUD, HELLO, line.link)
  return { hub, line, computer }
}

/** The id of the last request the hub sent. */
function lastRequestId(sent: ServerToComputer[]): number {
  const request = sent.findLast((message) => message.type === "request")
  if (request === undefined) {
    throw new Error("No request sent.")
  }
  return request.id
}

describe("the hub", () => {
  it("knows which computers are online, and whose", () => {
    const { hub, computer } = attachAlice()

    expect(hub.isOnline("alice", "c1")).toBe(true)
    expect(hub.isOnline("bob", "c1")).toBe(false)
    expect(hub.online("alice")).toMatchObject([{ computerId: "c1", hello: { os: "linux" } }])
    expect(hub.online("bob")).toEqual([])

    computer.detach()
    expect(hub.isOnline("alice", "c1")).toBe(false)
  })

  it("sends a request, passes output on as it comes, and resolves with the reply", async () => {
    const { hub, line, computer } = attachAlice()
    const chunks: string[] = []
    const answer = hub.request(
      "alice",
      "c1",
      "shell.run",
      { command: "ls" },
      { onChunk: (data) => chunks.push(data) },
    )

    const id = lastRequestId(line.sent)
    expect(line.sent).toEqual([{ type: "request", id, method: "shell.run", params: { command: "ls" } }])
    computer.receive({ type: "chunk", id, data: "a.txt\n" })
    computer.receive({ type: "reply", id, result: { exitCode: 0, killed: false } })

    await expect(answer).resolves.toEqual({ exitCode: 0, killed: false })
    expect(chunks).toEqual(["a.txt\n"])
  })

  it("rejects with the computer's own error", async () => {
    const { hub, line, computer } = attachAlice()
    const answer = hub.request("alice", "c1", "files.read", { path: "x.md" })
    computer.receive({
      type: "reply",
      id: lastRequestId(line.sent),
      error: { message: "No such file: x.md", code: "not_found" },
    })

    await expect(answer).rejects.toMatchObject({ message: "No such file: x.md", code: "not_found" })
  })

  it("cancels on the computer when stopped, and doesn't wait for it", async () => {
    const { hub, line } = attachAlice()
    const stop = new AbortController()
    const answer = hub.request("alice", "c1", "shell.run", { command: "sleep 100" }, { signal: stop.signal })
    const id = lastRequestId(line.sent)
    stop.abort()

    await expect(answer).rejects.toMatchObject({ code: "cancelled" })
    expect(line.sent.at(-1)).toEqual({ type: "cancel", id })
  })

  it("gives up and cancels when there's no reply in time", async () => {
    const { hub, line } = attachAlice()
    const answer = hub.request("alice", "c1", "shell.run", { command: "sleep 100" }, { timeoutMs: 10 })

    await expect(answer).rejects.toMatchObject({ code: "timeout" })
    expect(line.sent.at(-1)).toMatchObject({ type: "cancel" })
  })

  it("ignores a reply that comes after it gave up", async () => {
    const { hub, line, computer } = attachAlice()
    const stop = new AbortController()
    const answer = hub.request("alice", "c1", "shell.run", { command: "ls" }, { signal: stop.signal })
    const id = lastRequestId(line.sent)
    stop.abort()
    await expect(answer).rejects.toBeInstanceOf(ComputerRequestError)

    expect(() =>
      computer.receive({ type: "reply", id, result: { exitCode: 0, killed: false } }),
    ).not.toThrow()
  })

  it("fails what was waiting when the computer goes away", async () => {
    const { hub, computer } = attachAlice()
    const answer = hub.request("alice", "c1", "shell.run", { command: "sleep 100" })
    computer.detach()

    await expect(answer).rejects.toMatchObject({ code: "offline" })
  })

  it("refuses a request to a computer that's offline, or someone else's", async () => {
    const { hub } = attachAlice()

    await expect(hub.request("alice", "nope", "shell.run", { command: "ls" })).rejects.toMatchObject({
      code: "offline",
    })
    await expect(hub.request("bob", "c1", "shell.run", { command: "ls" })).rejects.toMatchObject({
      code: "offline",
    })
  })

  it("replaces an older connection from the same computer, failing its requests", async () => {
    const { hub, line: oldLine, computer: oldComputer } = attachAlice()
    const waiting = hub.request("alice", "c1", "shell.run", { command: "sleep 100" })

    const newLine = fakeLink()
    const newComputer = hub.attach(ALICE_CLOUD, HELLO, newLine.link)
    await expect(waiting).rejects.toMatchObject({ code: "offline" })
    expect(oldLine.closed).toEqual([CLOSE_REPLACED])

    // The old connection closing later doesn't take the new one offline.
    oldComputer.detach()
    expect(hub.isOnline("alice", "c1")).toBe(true)

    const answer = hub.request("alice", "c1", "shell.run", { command: "ls" })
    newComputer.receive({
      type: "reply",
      id: lastRequestId(newLine.sent),
      result: { exitCode: 0, killed: false },
    })
    await expect(answer).resolves.toMatchObject({ exitCode: 0 })
  })

  it("waits for a computer to come online, but only its own user's", async () => {
    const hub = new ComputerHub()
    let online = false
    const waiting = hub.waitUntilOnline("alice", "c1", 1000).then(() => {
      online = true
    })

    hub.attach({ computerId: "c1", userId: "bob" }, HELLO, fakeLink().link)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(online).toBe(false)

    hub.attach(ALICE_CLOUD, HELLO, fakeLink().link)
    await waiting
    expect(online).toBe(true)
  })

  it("stops waiting after the time it was given", async () => {
    const hub = new ComputerHub()
    await expect(hub.waitUntilOnline("alice", "c1", 10)).rejects.toMatchObject({ code: "offline" })
  })

  it("calls a computer idle once nothing has run on it for a while", async () => {
    const { hub, line, computer } = attachAlice()
    const now = Date.now()
    expect(hub.idle(60_000, now)).toEqual([])
    expect(hub.idle(60_000, now + 60_000).map((online) => online.computerId)).toEqual(["c1"])

    // While a request is running it's never idle.
    const answer = hub.request("alice", "c1", "shell.run", { command: "sleep 100" })
    expect(hub.idle(60_000, now + 600_000)).toEqual([])
    computer.receive({ type: "reply", id: lastRequestId(line.sent), result: { exitCode: 0, killed: false } })
    await answer
    expect(hub.idle(60_000, Date.now() + 1000)).toEqual([])
  })
})
