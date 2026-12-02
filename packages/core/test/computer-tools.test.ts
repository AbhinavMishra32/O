/**
 * The shell and file tools, end to end without Docker or a network: a fake
 * provider "boots" an in-process computer that answers with the real
 * handlers (packages/computer) on a temporary folder.
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { computerHandlers, type Handler } from "@app/computer"
import type { MachineInfo, MachineProvider, MachineSpec } from "@app/machines"
import type { ComputerMethod, ComputerRequest, ServerToComputer } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { CloudMachines } from "../src/computers/cloud-machines.ts"
import { ComputerHub } from "../src/computers/hub.ts"
import { CloudComputer } from "../src/tools/cloud-computer.ts"
import { createFileTools } from "../src/tools/file-tools.ts"
import { createShellTool } from "../src/tools/shell-tool.ts"
import type { ToolContext, ToolDef } from "../src/tools/tool.ts"
import { createTestCore } from "./helpers.ts"

/** A provider whose machine is this process, with a temporary folder as /workspace. */
class InProcessProvider implements MachineProvider {
  readonly kind = "in-process"
  created = 0
  private boot: (token: string) => void

  constructor(boot: (token: string) => void) {
    this.boot = boot
  }

  async create(spec: MachineSpec): Promise<MachineInfo> {
    this.created++
    setTimeout(() => this.boot(spec.env.O_COMPUTER_TOKEN ?? ""), 1)
    return { id: spec.name, state: "starting" }
  }

  async start(): Promise<void> {}
  async stop(): Promise<void> {}
  async destroy(): Promise<void> {}
  async info(id: string): Promise<MachineInfo> {
    return { id, state: "running" }
  }
}

async function setup() {
  const core = await createTestCore()
  const hub = new ComputerHub()
  const home = mkdtempSync(join(tmpdir(), "tools-home-"))
  const handlers = computerHandlers({ home, runAs: null, browser: null }).handlers
  const running = new Map<number, AbortController>()

  const provider = new InProcessProvider(async (token) => {
    const identity = await core.computers.authenticate(token)
    if (identity === null) {
      throw new Error("bad token")
    }
    const computer = hub.attach(
      identity,
      {
        type: "hello",
        protocol: 1,
        os: "linux",
        arch: "x64",
        hostname: "test",
        home,
        capabilities: ["shell", "files"],
      },
      {
        send: (message: ServerToComputer) => {
          if (message.type === "cancel") {
            running.get(message.id)?.abort()
          } else if (message.type === "request") {
            void answer(message)
          }
        },
        close: () => {},
      },
    )

    // What serve.ts does, minus the WebSocket.
    async function answer(request: ComputerRequest) {
      const controller = new AbortController()
      running.set(request.id, controller)
      const handler = handlers[request.method] as Handler<ComputerMethod>
      try {
        const result = await handler(request.params, {
          signal: controller.signal,
          chunk: (data) => computer.receive({ type: "chunk", id: request.id, data }),
          unsentBytes: () => 0,
        })
        computer.receive({ type: "reply", id: request.id, result })
      } catch (error) {
        const failure = error as Error & { code?: "not_found" }
        computer.receive({
          type: "reply",
          id: request.id,
          error: { message: failure.message, code: failure.code ?? "failed" },
        })
      }
    }
  })

  const machines = new CloudMachines(core.computers, hub, { provider, serverUrl: "ws://test" })
  const cloud = new CloudComputer(machines, hub)
  const files = createFileTools(cloud) as ToolDef<Record<string, unknown>>[]
  return {
    provider,
    shell: createShellTool(cloud),
    readFile: named(files, "read_file"),
    writeFile: named(files, "write_file"),
    editFile: named(files, "edit_file"),
    listDir: named(files, "list_dir"),
  }
}

function named(tools: ToolDef<Record<string, unknown>>[], name: string): ToolDef<Record<string, unknown>> {
  const tool = tools.find((candidate) => candidate.name === name)
  if (tool === undefined) {
    throw new Error(`No tool named ${name}`)
  }
  return tool
}

function makeContext(signal = new AbortController().signal) {
  const progress: string[] = []
  const context: ToolContext = {
    userId: "alice",
    agentId: "a1",
    chatId: "c1",
    runId: "r1",
    signal,
    progress: (text) => progress.push(text),
    show: () => {},
  }
  return { context, progress }
}

describe("the shell tool", () => {
  it("starts the cloud computer the first time, shows output live, and returns it with the exit code", async () => {
    const { provider, shell } = await setup()
    const { context, progress } = makeContext()
    const result = await shell.run({ command: "echo hello; echo world" }, context)

    expect(provider.created).toBe(1)
    expect(result).toEqual({ text: "hello\nworld\n[exit code 0]", isError: false })
    expect(progress.at(-1)).toContain("world")
  })

  it("marks a failing command as an error, with its output", async () => {
    const { shell } = await setup()
    const result = await shell.run({ command: "echo nope >&2; exit 2" }, makeContext().context)

    expect(result).toEqual({ text: "nope\n[exit code 2]", isError: true })
  })

  it("stops after its timeout", async () => {
    const { shell } = await setup()
    const result = await shell.run({ command: "sleep 30", timeout_seconds: 1 }, makeContext().context)

    expect(result).toEqual({ text: "[stopped after 1 s]", isError: true })
  })

  it("stops when the turn is stopped", async () => {
    const { shell } = await setup()
    const stop = new AbortController()
    const running = shell.run({ command: "echo started; sleep 30" }, makeContext(stop.signal).context)
    setTimeout(() => stop.abort(), 300)

    expect(await running).toEqual({ text: "started\n[Stopped.]", isError: true })
  })
})

describe("the file tools", () => {
  it("write, read with line numbers, list", async () => {
    const { writeFile, readFile, listDir } = await setup()
    const { context } = makeContext()

    expect(
      await writeFile.run({ path: "site/index.html", content: "<h1>Hi</h1>\n<p>there</p>\n" }, context),
    ).toEqual({
      text: "Wrote site/index.html (25 bytes).",
    })
    expect(await readFile.run({ path: "site/index.html" }, context)).toEqual({
      text: "     1\t<h1>Hi</h1>\n     2\t<p>there</p>",
    })
    expect(await listDir.run({}, context)).toEqual({ text: "site/" })
    expect(await listDir.run({ path: "site" }, context)).toEqual({ text: "index.html  25 B" })
  })

  it("edits, and hands mistakes back for the model to fix", async () => {
    const { writeFile, editFile, readFile } = await setup()
    const { context } = makeContext()
    await writeFile.run({ path: "a.txt", content: "one two two" }, context)

    expect(await editFile.run({ path: "a.txt", old_text: "one", new_text: "1" }, context)).toEqual({
      text: "Edited a.txt.",
    })
    expect(await editFile.run({ path: "a.txt", old_text: "two", new_text: "2" }, context)).toMatchObject({
      isError: true,
      text: expect.stringContaining("appears 2 times"),
    })
    expect(await readFile.run({ path: "missing.md" }, context)).toEqual({
      text: "No such file or folder: missing.md",
      isError: true,
    })
  })

  it("say what they do, in words", async () => {
    const { readFile, writeFile, editFile, listDir } = await setup()

    expect(readFile.activity?.({ path: "site/index.html" })).toEqual({
      activity: "Reading index.html",
      activityDone: "Read index.html",
    })
    expect(writeFile.activity?.({ path: "notes.md", content: "" })).toEqual({
      activity: "Writing notes.md",
      activityDone: "Wrote notes.md",
    })
    expect(editFile.activity?.({ path: "src/app.ts" })?.activity).toBe("Editing app.ts")
    expect(listDir.activity?.({})).toEqual({
      activity: "Looking in the workspace",
      activityDone: "Looked in the workspace",
    })
  })
})
