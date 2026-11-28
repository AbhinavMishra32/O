/**
 * Keeps each user's cloud computer running when it's needed, and stopped
 * when it isn't.
 *
 *   await machines.ensureRunning("dana")    before anything is sent to her cloud computer
 *   await machines.stop("dana")             stop it now (the Computers page)
 *   machines.startIdleStops()               every minute: stop the ones nobody has used in 15 min
 *
 * ensureRunning, for Dana's cloud computer:
 *
 *   connected already                → done
 *   never booted (no machine yet)    → a new token, provider.create(…), remember the machine
 *   stopped (or in trouble)          → provider.start(machine)
 *   gone (deleted outside O)         → create again; Docker's volumes bring the disk back
 *   starting / running               → nothing to do: it's on its way
 *   then, every case                 → wait until it dials in and says hello (up to 90 s)
 *
 * Two tool calls at once share one start, so a computer is never booted twice.
 *
 * Idle: the hub knows when each computer last had something to do. A cloud
 * computer with nothing running for 15 minutes is stopped. Its disk stays;
 * the next ensureRunning starts it again. Desktops are never stopped: they're
 * the user's own machines.
 *
 * Uses:    @app/machines (MachineProvider), computers/service.ts, computers/hub.ts
 * Used by: index.ts (core.machines), apps/server (idle stops), later the tools (5.5)
 * Built:   5.4
 */
import type { MachineProvider } from "@app/machines"
import { InvalidRequestError } from "../errors.ts"
import type { ComputerHub } from "./hub.ts"
import type { ComputerInfo, ComputerService } from "./service.ts"

/** How cloud computers are booted. */
export interface CloudSetup {
  provider: MachineProvider
  /** Where a cloud computer dials in, as the machine sees it: ws://host.docker.internal:3000/api/computers/connect */
  serverUrl: string
  /** Its computers have a browser and nothing else (the "local" provider): agents get no shell and no files. */
  browserOnly?: boolean
}

/** How long a machine gets to boot and dial in. */
export const BOOT_TIMEOUT_MS = 90_000

/** How long a cloud computer may sit with nothing to do before it's stopped. */
export const IDLE_STOP_MS = 15 * 60_000

const IDLE_CHECK_EVERY_MS = 60_000

export class CloudMachines {
  private computers: ComputerService
  private hub: ComputerHub
  private setup: CloudSetup | null
  /** Starts in progress, by computer id, so a second caller waits for the first. */
  private starting = new Map<string, Promise<void>>()

  constructor(computers: ComputerService, hub: ComputerHub, setup: CloudSetup | null) {
    this.computers = computers
    this.hub = hub
    this.setup = setup
  }

  /** The user's cloud computer, connected and ready for requests. */
  async ensureRunning(userId: string): Promise<ComputerInfo> {
    const cloud = await this.computers.cloud(userId)
    if (this.hub.isOnline(userId, cloud.id)) {
      return cloud
    }

    const already = this.starting.get(cloud.id)
    if (already !== undefined) {
      await already
      return await this.computers.get(userId, cloud.id)
    }

    const boot = this.boot(userId, cloud.id)
    this.starting.set(cloud.id, boot)
    try {
      await boot
    } finally {
      this.starting.delete(cloud.id)
    }
    return await this.computers.get(userId, cloud.id)
  }

  /** Stops the user's cloud computer now, if it has a machine. Its disk stays. */
  async stop(userId: string): Promise<void> {
    if (this.setup === null) {
      return
    }
    const cloud = await this.computers.cloud(userId)
    const machine = await this.computers.machine(userId, cloud.id)
    if (machine.machineId !== null) {
      await this.setup.provider.stop(machine.machineId)
    }
  }

  /** Stops every cloud computer that's had nothing to do for IDLE_STOP_MS. */
  async stopIdle(now = Date.now()): Promise<void> {
    if (this.setup === null) {
      return
    }
    for (const online of this.hub.idle(IDLE_STOP_MS, now)) {
      const computer = await this.computers.get(online.userId, online.computerId)
      const machine = await this.computers.machine(online.userId, online.computerId)
      if (computer.kind !== "cloud" || machine.machineId === null) {
        continue
      }
      try {
        await this.setup.provider.stop(machine.machineId)
      } catch (error) {
        // Try again at the next check; one stuck machine mustn't stop the others.
        console.error(`Couldn't stop idle computer ${computer.id}:`, error)
      }
    }
  }

  /** Checks for idle computers every minute. Returns a function that stops checking. */
  startIdleStops(): () => void {
    const timer = setInterval(() => {
      void this.stopIdle()
    }, IDLE_CHECK_EVERY_MS)
    timer.unref()
    return () => clearInterval(timer)
  }

  private async boot(userId: string, computerId: string): Promise<void> {
    const setup = this.setup
    if (setup === null) {
      throw new InvalidRequestError("This server has no cloud computers set up (COMPUTER_PROVIDER).")
    }

    const machine = await this.computers.machine(userId, computerId)
    if (machine.machineId === null || machine.provider !== setup.provider.kind) {
      await this.create(userId, computerId, setup)
    } else {
      const info = await setup.provider.info(machine.machineId)
      if (info.state === "gone") {
        await this.create(userId, computerId, setup)
      } else if (info.state === "stopped" || info.state === "error") {
        await setup.provider.start(machine.machineId)
      }
      // "starting", "running", "stopping": it's on its way (or will reconnect); just wait.
    }

    await this.hub.waitUntilOnline(userId, computerId, BOOT_TIMEOUT_MS)
  }

  /** Boots a new machine for the cloud computer, with a fresh token. */
  private async create(userId: string, computerId: string, setup: CloudSetup): Promise<void> {
    const token = await this.computers.issueCloudToken(userId)
    const machine = await setup.provider.create({
      name: `o-computer-${computerId}`,
      env: { O_SERVER_URL: setup.serverUrl, O_COMPUTER_TOKEN: token },
    })
    await this.computers.saveMachine(userId, computerId, {
      provider: setup.provider.kind,
      machineId: machine.id,
    })
  }
}
