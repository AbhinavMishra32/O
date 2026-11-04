/**
 * Starting the cloud computer when it's needed and stopping it when it's
 * idle, with a fake provider whose machines "boot" by attaching to the hub.
 */
import type { MachineInfo, MachineProvider, MachineSpec, MachineState } from "@app/machines"
import type { ComputerHello } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { CloudMachines, IDLE_STOP_MS } from "../src/computers/cloud-machines.ts"
import { ComputerHub } from "../src/computers/hub.ts"
import { InvalidRequestError } from "../src/errors.ts"
import { createTestCore } from "./helpers.ts"

const HELLO: ComputerHello = {
  type: "hello",
  protocol: 1,
  os: "linux",
  arch: "x64",
  hostname: "vm",
  home: "/workspace",
  capabilities: ["shell", "files"],
}

/**
 * A provider whose machines dial in by themselves: create and start attach
 * the computer to the hub, using the token from the machine's env.
 */
class FakeProvider implements MachineProvider {
  readonly kind = "fake"
  calls: string[] = []
  state: MachineState = "stopped"
  private token = ""
  private boot: (token: string) => void

  constructor(boot: (token: string) => void) {
    this.boot = boot
  }

  async create(spec: MachineSpec): Promise<MachineInfo> {
    this.calls.push(`create ${spec.name}`)
    this.token = spec.env.O_COMPUTER_TOKEN ?? ""
    this.state = "running"
    setTimeout(() => this.boot(this.token), 5)
    return { id: spec.name, state: "starting" }
  }

  async start(id: string): Promise<void> {
    this.calls.push(`start ${id}`)
    this.state = "running"
    setTimeout(() => this.boot(this.token), 5)
  }

  async stop(id: string): Promise<void> {
    this.calls.push(`stop ${id}`)
    this.state = "stopped"
  }

  async destroy(id: string): Promise<void> {
    this.calls.push(`destroy ${id}`)
  }

  async info(id: string): Promise<MachineInfo> {
    return { id, state: this.state }
  }
}

async function setup() {
  const core = await createTestCore()
  const hub = new ComputerHub()
  const detachers: (() => void)[] = []
  const provider = new FakeProvider(async (token) => {
    const identity = await core.computers.authenticate(token)
    if (identity === null) {
      throw new Error("The machine was given a token that doesn't work.")
    }
    const attached = hub.attach(identity, HELLO, { send: () => {}, close: () => {} })
    detachers.push(() => attached.detach())
  })
  const machines = new CloudMachines(core.computers, hub, { provider, serverUrl: "ws://server" })
  /** The machine went down (stopped, crashed). */
  const goOffline = () => {
    for (const detach of detachers.splice(0)) {
      detach()
    }
  }
  return { core, hub, provider, machines, goOffline }
}

describe("the cloud computer's machine", () => {
  it("is created the first time, with a token that lets it in", async () => {
    const { core, hub, provider, machines } = await setup()
    const cloud = await machines.ensureRunning("alice")

    expect(provider.calls).toEqual([`create o-computer-${cloud.id}`])
    expect(hub.isOnline("alice", cloud.id)).toBe(true)
    expect(await core.computers.machine("alice", cloud.id)).toEqual({
      provider: "fake",
      machineId: `o-computer-${cloud.id}`,
    })
  })

  it("isn't touched when it's already connected", async () => {
    const { provider, machines } = await setup()
    await machines.ensureRunning("alice")
    await machines.ensureRunning("alice")

    expect(provider.calls).toHaveLength(1)
  })

  it("is started again when it was stopped, not made again", async () => {
    const { provider, machines, goOffline } = await setup()
    const cloud = await machines.ensureRunning("alice")
    await machines.stop("alice")
    goOffline()
    await machines.ensureRunning("alice")

    expect(provider.calls).toEqual([
      `create o-computer-${cloud.id}`,
      `stop o-computer-${cloud.id}`,
      `start o-computer-${cloud.id}`,
    ])
  })

  it("is made again if the provider lost it", async () => {
    const { provider, machines, goOffline } = await setup()
    await machines.ensureRunning("alice")
    goOffline()
    provider.state = "gone"
    await machines.ensureRunning("alice")

    expect(provider.calls.filter((call) => call.startsWith("create"))).toHaveLength(2)
  })

  it("boots once when two calls need it at the same time", async () => {
    const { provider, machines } = await setup()
    const [first, second] = await Promise.all([
      machines.ensureRunning("alice"),
      machines.ensureRunning("alice"),
    ])

    expect(first.id).toBe(second.id)
    expect(provider.calls).toHaveLength(1)
  })

  it("can't start without a provider set up", async () => {
    const core = await createTestCore()
    const machines = new CloudMachines(core.computers, new ComputerHub(), null)
    await expect(machines.ensureRunning("alice")).rejects.toThrow(InvalidRequestError)
  })

  it("is stopped after sitting idle, but not while something runs or before its time", async () => {
    const { hub, provider, machines } = await setup()
    const cloud = await machines.ensureRunning("alice")
    const now = Date.now()

    await machines.stopIdle(now + IDLE_STOP_MS - 1000)
    expect(provider.calls.some((call) => call.startsWith("stop"))).toBe(false)

    // A long command keeps it awake however long it takes.
    const running = hub.request("alice", cloud.id, "shell.run", { command: "sleep 3600" })
    running.catch(() => {})
    await machines.stopIdle(now + IDLE_STOP_MS * 4)
    expect(provider.calls.some((call) => call.startsWith("stop"))).toBe(false)
  })

  it("stops an idle one", async () => {
    const { provider, machines } = await setup()
    const cloud = await machines.ensureRunning("alice")
    await machines.stopIdle(Date.now() + IDLE_STOP_MS)

    expect(provider.calls.at(-1)).toBe(`stop o-computer-${cloud.id}`)
  })
})
