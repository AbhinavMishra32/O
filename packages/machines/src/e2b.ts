/**
 * Machines as E2B sandboxes: small cloud VMs, one per user's cloud computer.
 *
 *   create   Sandbox.create(our template, { envs, timeout → pause })   then start the computer program
 *   start    Sandbox.connect(id)       resumes a paused sandbox, files and memory as they were
 *   stop     Sandbox.pause(id)         files and memory kept (open tabs, the cookie jar); nothing billed for compute
 *   destroy  Sandbox.kill(id)
 *   info     Sandbox.getInfo(id)       running, paused (our "stopped"), or gone
 *
 * Why E2B: full internet from every sandbox (it dials our server and browses
 * any site), pause keeps memory too and paused sandboxes are kept until
 * deleted, and templates are built in E2B's cloud from our Dockerfile
 * (apps/computer: pnpm --filter @app/computer-program template).
 *
 * A sandbox doesn't run the image's CMD, so after creating or resuming one
 * we start the computer program ourselves, as root, unless it's already
 * running (after a full pause it is: it carries on and reconnects). Its
 * O_SERVER_URL and O_COMPUTER_TOKEN are the sandbox's own environment, set
 * when it's created, so a resume needs nothing new.
 *
 * E2B's free plan runs a sandbox for at most an hour at a time. When that
 * runs out, it pauses (onTimeout: "pause"), and the next tool call resumes it.
 *
 * Every call goes through `E2BApi`, so tests can hand in their own and see
 * the calls without E2B.
 *
 * Uses:    provider.ts, the e2b SDK
 * Used by: apps/server (config picks the provider), O's core: computers/cloud-machines.ts
 * Built:   5.6
 */
import { NotFoundError, Sandbox } from "e2b"
import type { MachineInfo, MachineProvider, MachineSpec } from "./provider.ts"

/** How long a sandbox runs before E2B pauses it: the free plan's most. Each start begins a new hour. */
export const SESSION_MS = 60 * 60_000

/**
 * Starts the computer program in the background, unless it's running already.
 * The check matches only a command line that starts with "node …": this
 * shell's own line contains the path too, and mustn't count.
 */
export const LAUNCH_PROGRAM =
  "pgrep -f '^node /opt/o/computer.mjs' >/dev/null || " +
  "(setsid nohup node /opt/o/computer.mjs >>/var/log/o-computer.log 2>&1 </dev/null &)"

/** The few E2B calls we make. */
export interface E2BApi {
  /** Makes a sandbox and returns its id. */
  create(template: string, env: Record<string, string>, name: string): Promise<string>
  /** Resumes it if it's paused. */
  connect(id: string): Promise<void>
  pause(id: string): Promise<void>
  kill(id: string): Promise<void>
  /** "running" or "paused"; null when there's no such sandbox. */
  state(id: string): Promise<"running" | "paused" | null>
  /** Runs a shell command in it, as root. */
  runAsRoot(id: string, command: string): Promise<void>
}

export interface E2BOptions {
  /** Our template's name on E2B, e.g. "o-computer". */
  template: string
  /** The E2B API key (E2B_API_KEY). */
  apiKey: string
  /** How to call E2B. Leave it out to use the real SDK. */
  api?: E2BApi
}

export class E2BProvider implements MachineProvider {
  readonly kind = "e2b"
  private template: string
  private api: E2BApi

  constructor(options: E2BOptions) {
    this.template = options.template
    this.api = options.api ?? sdkApi(options.apiKey)
  }

  async create(spec: MachineSpec): Promise<MachineInfo> {
    const id = await this.api.create(this.template, spec.env, spec.name)
    await this.api.runAsRoot(id, LAUNCH_PROGRAM)
    return { id, state: "starting" }
  }

  async start(id: string): Promise<void> {
    await this.api.connect(id)
    // After a full pause the program is still running; after anything else, start it.
    await this.api.runAsRoot(id, LAUNCH_PROGRAM)
  }

  async stop(id: string): Promise<void> {
    await this.api.pause(id)
  }

  async destroy(id: string): Promise<void> {
    await this.api.kill(id)
  }

  async info(id: string): Promise<MachineInfo> {
    const state = await this.api.state(id)
    if (state === null) {
      return { id, state: "gone" }
    }
    if (state === "paused") {
      return { id, state: "stopped" }
    }
    return { id, state: "running" }
  }
}

/** The real E2B, through its SDK. */
function sdkApi(apiKey: string): E2BApi {
  return {
    async create(template, env, name) {
      const sandbox = await Sandbox.create(template, {
        apiKey,
        envs: env,
        metadata: { name },
        timeoutMs: SESSION_MS,
        lifecycle: { onTimeout: "pause" },
      })
      return sandbox.sandboxId
    },

    async connect(id) {
      await Sandbox.connect(id, { apiKey, timeoutMs: SESSION_MS })
    },

    async pause(id) {
      await Sandbox.pause(id, { apiKey })
    },

    async kill(id) {
      await Sandbox.kill(id, { apiKey })
    },

    async state(id) {
      try {
        const info = await Sandbox.getInfo(id, { apiKey })
        return info.state
      } catch (error) {
        if (error instanceof NotFoundError) {
          return null
        }
        throw error
      }
    },

    async runAsRoot(id, command) {
      const sandbox = await Sandbox.connect(id, { apiKey, timeoutMs: SESSION_MS })
      await sandbox.commands.run(command, { user: "root" })
    },
  }
}
