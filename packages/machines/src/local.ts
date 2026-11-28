/**
 * The "local" provider: a user's cloud computer is a process on this machine,
 * with a browser and nothing else. For trying things on your own machine,
 * without Docker or an E2B account.
 *
 *   new LocalProvider({ program: "apps/computer/src/local.ts" })
 *
 *   create   starts the program, as a child of the server, and waits until it says it found a browser
 *   stop     ends it (idle, or the server is stopping); there's no disk to keep
 *   info     "running", or "gone" once it has ended: the next use creates it again
 *
 * There's no virtual machine around it, so it only ever gets a browser, never a
 * shell or files (apps/computer/src/local.ts). The child gets none of the
 * server's environment beyond what a browser needs: no keys, no database address.
 *
 * Uses:    provider.ts, node:child_process
 * Used by: apps/server (COMPUTER_PROVIDER=local)
 * Built:   5.7
 */
import { type ChildProcess, fork } from "node:child_process"
import type { MachineInfo, MachineProvider, MachineSpec } from "./provider.ts"

export interface LocalOptions {
  /** The program to run: the path of apps/computer/src/local.ts. */
  program: string
}

/** What of this process's environment the program gets. */
const PASSED_ON = ["PATH", "HOME", "USER", "TMPDIR", "TEMP", "LANG", "SYSTEMROOT", "LOCALAPPDATA"]
const BROWSER_SETTINGS = ["BROWSER_PATH", "PLAYWRIGHT_BROWSERS_PATH"]

export class LocalProvider implements MachineProvider {
  readonly kind = "local"
  private program: string
  private running = new Map<string, ChildProcess>()

  constructor(options: LocalOptions) {
    this.program = options.program
  }

  async create(spec: MachineSpec): Promise<MachineInfo> {
    const env: Record<string, string> = { ...spec.env }
    for (const name of [...PASSED_ON, ...BROWSER_SETTINGS]) {
      const value = process.env[name]
      if (value !== undefined) {
        env[name] = value
      }
    }

    // fork: it's told when this process ends, however that happens, and ends too.
    const child = fork(this.program, [], {
      env,
      execArgv: [],
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    })
    await started(child)
    // It doesn't keep the server from stopping.
    child.unref()
    child.channel?.unref()

    const id = `${spec.name}:${child.pid}`
    this.running.set(id, child)
    child.once("exit", () => this.running.delete(id))
    return { id, state: "running" }
  }

  /** Nothing to start again: a stopped one is gone, and the next use creates it. */
  async start(id: string): Promise<void> {
    if (!this.running.has(id)) {
      throw new Error("The local browser has ended.")
    }
  }

  async stop(id: string): Promise<void> {
    this.running.get(id)?.kill("SIGTERM")
  }

  async destroy(id: string): Promise<void> {
    await this.stop(id)
  }

  async info(id: string): Promise<MachineInfo> {
    return { id, state: this.running.has(id) ? "running" : "gone" }
  }
}

/** What the program says once: it's dialing in, or why it can't. */
interface LocalWord {
  ready: boolean
  message?: string
}

/** Waits for the program's first word, so "there's no browser" is said at once instead of after a long wait. */
function started(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once("error", reject)
    child.once("exit", () => reject(new Error("The local browser didn't start.")))
    child.once("message", (word: LocalWord) => {
      if (word.ready) {
        resolve()
      } else {
        reject(new Error(word.message ?? "The local browser didn't start."))
      }
    })
  })
}
