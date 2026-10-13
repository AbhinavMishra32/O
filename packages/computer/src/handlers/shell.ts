/**
 * shell.run: runs a command in the computer's shell and streams what it
 * prints.
 *
 *   shell.run { command: "npm test", cwd: "site" }
 *     $SHELL -lc "npm test"     (bash on a cloud computer, your own shell on a Mac)
 *     in <home>/site            (a relative cwd starts at home)
 *     stdout and stderr         sent as chunks, in the order they come
 *     ends                      → { exitCode: 0, killed: false }
 *     Stop, or timeoutMs        → SIGTERM to the whole process group, SIGKILL 2 s later
 *                               → { exitCode: null, killed: true }
 *
 * The command runs in its own process group, so stopping `npm test` also
 * stops the node it started, not just npm.
 *
 * On a cloud computer it runs as the `agent` user with a clean environment
 * (run-as.ts), so the command can't read the program's token or the
 * browser's cookies.
 *
 * A server meant to keep running must be started in the background with its
 * output going to a file (`npm run dev > dev.log 2>&1 &`). Otherwise it holds
 * the output open and the command never finishes.
 *
 * Uses:    handler.ts, paths.ts, run-as.ts, node:child_process
 * Used by: handlers/index.ts
 * Built:   5.5 · as the agent's user 5.6
 */
import { spawn } from "node:child_process"
import type { Handler } from "../handler.ts"
import { resolvePath } from "../paths.ts"
import { agentEnv, type LinuxUser } from "../run-as.ts"

/** How long a stopped command gets to end by itself before it's killed. */
const KILL_AFTER_MS = 2000

/** `runAs`: the user commands run as (the cloud computer's `agent`), or null to run as this program. */
export function shellHandler(home: string, runAs: LinuxUser | null = null): Handler<"shell.run"> {
  return (params, call) => {
    return new Promise((resolve, reject) => {
      const child = spawn(shellPath(runAs), ["-lc", params.command], {
        cwd: resolvePath(home, params.cwd ?? "."),
        stdio: ["ignore", "pipe", "pipe"],
        // Its own process group, so the whole group can be stopped together.
        detached: true,
        ...asThatUser(runAs),
      })

      let killed = false
      let killTimer: ReturnType<typeof setTimeout> | undefined
      let timeoutTimer: ReturnType<typeof setTimeout> | undefined

      const stop = () => {
        if (killed) {
          return
        }
        killed = true
        signalGroup(child.pid, "SIGTERM")
        killTimer = setTimeout(() => signalGroup(child.pid, "SIGKILL"), KILL_AFTER_MS)
      }

      child.stdout.setEncoding("utf8")
      child.stderr.setEncoding("utf8")
      child.stdout.on("data", (text: string) => call.chunk(text))
      child.stderr.on("data", (text: string) => call.chunk(text))

      call.signal.addEventListener("abort", stop)
      if (params.timeoutMs !== undefined) {
        timeoutTimer = setTimeout(stop, params.timeoutMs)
      }

      // The shell couldn't even start (no such folder, no shell).
      child.on("error", (error) => {
        call.signal.removeEventListener("abort", stop)
        clearTimeout(timeoutTimer)
        reject(error)
      })

      // Every output is read and the process is gone.
      child.on("close", (exitCode) => {
        call.signal.removeEventListener("abort", stop)
        clearTimeout(timeoutTimer)
        clearTimeout(killTimer)
        resolve({ exitCode: killed ? null : exitCode, killed })
      })
    })
  }
}

/** The user's own shell if it has one, bash otherwise. The agent's user gets bash. */
function shellPath(runAs: LinuxUser | null): string {
  if (runAs !== null) {
    return "/bin/bash"
  }
  return process.env.SHELL ?? "/bin/bash"
}

/** spawn's options for running as that user, with a clean environment. None when it's null. */
function asThatUser(runAs: LinuxUser | null) {
  if (runAs === null) {
    return {}
  }
  return { uid: runAs.uid, gid: runAs.gid, env: agentEnv(runAs) }
}

/** Sends a signal to the command's whole process group. It may already be gone. */
function signalGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) {
    return
  }
  try {
    process.kill(-pid, signal)
  } catch {
    // Already ended.
  }
}
