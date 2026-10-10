/**
 * The countdown tool: counts down a number of seconds, one a second, and
 * shows each number live while it runs. A small tool for trying out tools
 * that take a while (live progress, Stop).
 *
 *   countdown({ seconds: 3 })
 *     progress  "3"
 *     progress  "3\n2"
 *     progress  "3\n2\n1"
 *     result    "3\n2\n1\nDone: counted down from 3."
 *
 * Uses:    tools/tool.ts, typebox
 * Used by: index.ts (handed to the Runner)
 * Built:   4.2
 */
import { Type } from "typebox"
import type { ToolDef } from "./tool.ts"

const MAX_SECONDS = 600

/** How long one count takes. A setting only so tests don't wait. */
export interface CountdownOptions {
  tickMs?: number
}

export function createCountdownTool(options: CountdownOptions = {}): ToolDef<{ seconds: number }> {
  const tickMs = options.tickMs ?? 1000

  return {
    name: "countdown",
    description:
      "Counts down a number of seconds, one a second, showing each number to the person as it goes. " +
      "Use it when they ask for a countdown or a timer.",
    params: Type.Object({
      seconds: Type.Integer({
        minimum: 1,
        maximum: MAX_SECONDS,
        description: "How many seconds to count down from.",
      }),
    }),
    risk: "read",

    activity({ seconds }) {
      return {
        activity: `Counting down from ${seconds}`,
        activityDone: `Counted down from ${seconds}`,
      }
    },

    async run({ seconds }, context) {
      const counted: string[] = []

      for (let left = seconds; left >= 1; left--) {
        counted.push(String(left))
        context.progress(counted.join("\n"))

        const finished = await wait(tickMs, context.signal)
        if (!finished) {
          return { text: `Stopped at ${left}.`, isError: true }
        }
      }

      counted.push(`Done: counted down from ${seconds}.`)
      return { text: counted.join("\n") }
    },
  }
}

/** Waits `ms`. False if Stop came first. */
function wait(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false)
      return
    }

    function stopped() {
      clearTimeout(timer)
      resolve(false)
    }

    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stopped)
      resolve(true)
    }, ms)
    signal.addEventListener("abort", stopped, { once: true })
  })
}
