/**
 * The shell tool: runs a command on the agent's cloud computer.
 *
 *   shell({ command: "npm test", cwd: "site" })
 *     while it runs   the output so far, live in the chat (context.progress)
 *     then            the output, and how it ended, for the model:
 *
 *       > site@1.0.0 test
 *       ✓ 12 tests passed
 *       [exit code 0]
 *
 * It's a tool that can do anything, so the model writes its words ("Running
 * the tests" / "Ran the tests"), not the tool (4.2).
 *
 * Long output is cut in the middle for the model: the start (how it began)
 * and the end (how it finished) matter most.
 *
 * Uses:    tools/cloud-computer.ts, tools/tool.ts, typebox
 * Used by: index.ts (when cloud computers are set up)
 * Built:   5.5
 */
import { Type } from "typebox"
import { type CloudComputer, computerErrorResult } from "./cloud-computer.ts"
import type { ToolDef } from "./tool.ts"

export interface ShellArgs {
  command: string
  cwd?: string
  timeout_seconds?: number
}

export const DEFAULT_TIMEOUT_SECONDS = 120
export const MAX_TIMEOUT_SECONDS = 600

/** The most output the model gets back. */
export const MAX_OUTPUT_CHARS = 30_000
/** The most output shown live in the chat: the latest part. */
const MAX_LIVE_CHARS = 8000

const DESCRIPTION = `Run a shell command (bash) on your cloud computer: a Linux machine of your own with git, curl, python3 and node. Use it to build and run things, install packages, use git, and look around.

Your files live in /workspace, which is where commands start; it's kept between conversations and shared with the person's other agents. The machine starts by itself if it's off (that can take a few seconds).

A command that doesn't finish within timeout_seconds (default ${DEFAULT_TIMEOUT_SECONDS}, at most ${MAX_TIMEOUT_SECONDS}) is stopped. To start something that keeps running, like a dev server, run it in the background with its output going to a file: npm run dev > dev.log 2>&1 &

For reading and changing files, prefer read_file, write_file and edit_file.`

export function createShellTool(computer: CloudComputer): ToolDef<ShellArgs> {
  return {
    name: "shell",
    description: DESCRIPTION,
    params: Type.Object({
      command: Type.String({ description: "The command, as you'd type it in bash." }),
      cwd: Type.Optional(
        Type.String({ description: "Where to run it. Relative paths start at /workspace." }),
      ),
      timeout_seconds: Type.Optional(
        Type.Integer({
          minimum: 1,
          maximum: MAX_TIMEOUT_SECONDS,
          description: `Stop it after this many seconds. Default ${DEFAULT_TIMEOUT_SECONDS}.`,
        }),
      ),
    }),
    risk: "destructive",

    async run(args, context) {
      const timeoutSeconds = args.timeout_seconds ?? DEFAULT_TIMEOUT_SECONDS
      let output = ""

      try {
        const result = await computer.request(
          context,
          "shell.run",
          { command: args.command, cwd: args.cwd, timeoutMs: timeoutSeconds * 1000 },
          (data) => {
            output += data
            context.progress(output.slice(-MAX_LIVE_CHARS))
          },
        )
        const ending = result.killed
          ? `[stopped after ${timeoutSeconds} s]`
          : `[exit code ${result.exitCode}]`
        return {
          text: `${shorten(output)}\n${ending}`.trimStart(),
          isError: result.killed || result.exitCode !== 0,
        }
      } catch (error) {
        const failed = computerErrorResult(error)
        if (failed === null) {
          throw error
        }
        // Whatever it printed before it failed is still worth reading.
        return { text: `${shorten(output)}\n[${failed.text}]`.trimStart(), isError: true }
      }
    },
  }
}

/** Long output, cut in the middle: the first and the last parts are what matter. */
export function shorten(output: string): string {
  if (output.length <= MAX_OUTPUT_CHARS) {
    return output.trimEnd()
  }
  const head = output.slice(0, MAX_OUTPUT_CHARS / 4)
  const tail = output.slice(-(MAX_OUTPUT_CHARS * 3) / 4)
  const cut = output.length - head.length - tail.length
  return `${head}\n[… ${cut} characters cut …]\n${tail.trimEnd()}`
}
