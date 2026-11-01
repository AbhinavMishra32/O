/**
 * A model request that failed for a moment (busy, a rate limit, a dropped
 * connection), asked again: after 2, 8 and 20 seconds, four tries in all. A
 * rate limit that says when it resets is waited out, up to 90 seconds.
 *
 *   const streamFn = withRetries(models.streamSimple)     the same, only tougher
 *
 * It only asks again while nothing of the reply has been shown: what you've
 * seen can't be taken back. A reply that breaks off later is passed on as it
 * is, and the runner goes on from there (chat/runner.ts).
 *
 * Uses:    pi-agent-core (StreamFn), pi-ai
 * Used by: runtime/pi-runtime.ts · isTransient: chat/runner.ts
 * Built:   5.10
 */
import type { StreamFn } from "@earendil-works/pi-agent-core"
import { type AssistantMessageEvent, createAssistantMessageEventStream } from "@earendil-works/pi-ai"

export const RETRY_WAITS_MS = [2_000, 8_000, 20_000]

/** The longest a retry waits for a rate limit to reset. */
export const MAX_RESET_WAIT_MS = 90_000

/** What providers say when they can't answer now, and would a little later. */
const TRANSIENT =
  /service unavailable|high demand|server had an error|internal server error|bad gateway|gateway time-?out|overloaded|connection (closed|reset|error)|econnreset|etimedout|socket hang up|upstream connect|reset before headers|fetch failed|response payload is not completed|\bterminated\b|timed out|shutting down|websocket (error|closed)|rate limit|too many requests|throttl|\b429\b|\b50[234]\b|\b529\b/i

/** Out of credit or over a plan's limit: a minute later it's just as empty. */
const NEEDS_YOU = /quota|billing|credit|budget|usage limit/i

/** Whether the same request would probably go through a little later. */
export function isTransient(errorMessage: string): boolean {
  return TRANSIENT.test(errorMessage) && !NEEDS_YOU.test(errorMessage)
}

/** How long to wait before the next try. */
export function waitBefore(errorMessage: string, triesSoFar: number, now = Date.now()): number {
  const usual = RETRY_WAITS_MS[triesSoFar] ?? 0
  const resetsAt = /resets at:?\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/i.exec(errorMessage)
  if (resetsAt === null) {
    return usual
  }
  const untilReset = Date.parse(`${resetsAt[1]}T${resetsAt[2]}Z`) - now + 1_000
  return Math.min(MAX_RESET_WAIT_MS, Math.max(usual, untilReset))
}

/** `streamFn`, asking again when the provider fails for a moment. `wait` is for tests. */
export function withRetries(streamFn: StreamFn, wait = pause): StreamFn {
  return async (model, context, options) => {
    const out = createAssistantMessageEventStream()

    const ask = async () => {
      for (let tries = 0; ; tries++) {
        const source = await streamFn(model, context, options)
        // Held back until something of the reply is there to show.
        const held: AssistantMessageEvent[] = []
        let shown = false
        let failure: AssistantMessageEvent | null = null

        for await (const event of source) {
          if (!shown && event.type === "error") {
            failure = event
            break
          }
          held.push(event)
          if (event.type !== "start") {
            shown = true
          }
          if (shown) {
            for (const ready of held.splice(0)) {
              out.push(ready)
            }
          }
        }
        if (failure?.type !== "error") {
          return
        }

        const said = failure.error.errorMessage ?? ""
        const stopped = options?.signal?.aborted === true
        if (!stopped && tries < RETRY_WAITS_MS.length && isTransient(said)) {
          console.warn(`Model: ${said} (try ${tries + 1}), asking again`)
          await wait(waitBefore(said, tries), options?.signal)
          if (options?.signal?.aborted !== true) {
            continue
          }
        }
        // Out of tries, not worth another, or stopped: the failure as it was.
        for (const event of held) {
          out.push(event)
        }
        out.push(failure)
        return
      }
    }

    ask()
      .catch((error: unknown) => {
        out.push({
          type: "error",
          reason: "error",
          error: {
            role: "assistant",
            content: [],
            api: model.api,
            provider: model.provider,
            model: model.id,
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            stopReason: "error",
            errorMessage: error instanceof Error ? error.message : String(error),
            timestamp: Date.now(),
          },
        })
      })
      .finally(() => out.end())
    return out
  }
}

/** Waits, or less when the run is stopped. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener("abort", done, { once: true })
    if (signal?.aborted) {
      done()
    }
  })
}
