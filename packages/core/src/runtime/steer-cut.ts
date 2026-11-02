/**
 * Steering cuts the model's reply short: the request being answered is stopped
 * the moment your message is waiting, and pi's loop takes the message in and
 * asks again, in the same run. Without it, your message would wait for the
 * whole reply and every tool call in it.
 *
 * The cut reply keeps only the blocks the model had finished: those were shown
 * and saved, and a tool call it had written whole still runs. A block still
 * being written is dropped: nothing of it was saved, and the runtime tells the
 * apps to take it away (STEER_CUT_EVENT). A tool already running isn't
 * touched: your message waits for it.
 *
 * A message taken back before the cut lands leaves the reply alone.
 *
 * Uses:    pi's StreamFn and event stream
 * Used by: runtime/pi-runtime.ts (around every model request)
 * Built:   5.10
 */
import type { StreamFn } from "@earendil-works/pi-agent-core"
import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai"
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai"

/** What a run hears of the messages you steer it with (chat/runner.ts). */
export interface SteerWaiting {
  /** Calls `listener` each time a steer reaches the queue for this run's chat; returns how to stop listening. */
  onArrive(listener: () => void): () => void
  /** Whether a steer is waiting that this run hasn't taken in yet. */
  waiting(): Promise<boolean>
}

/** The replies cut short for a steer. */
export type CutReplies = WeakSet<AssistantMessage>

const NO_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}

const ARRIVED = Symbol("arrived")

/** `inner`, cut short whenever a steer arrives while it answers (or is already waiting when it's asked). */
export function cutForSteers(inner: StreamFn, steers: SteerWaiting, cut: CutReplies): StreamFn {
  return async (model, context, options) => {
    const controller = new AbortController()
    const outer = options?.signal
    const stop = () => controller.abort(outer?.reason)
    if (outer?.aborted) stop()
    else outer?.addEventListener("abort", stop, { once: true })

    let wake: () => void = () => {}
    let arrived = new Promise<typeof ARRIVED>((resolve) => {
      wake = () => resolve(ARRIVED)
    })
    const stopListening = steers.onArrive(() => wake())
    const out = createAssistantMessageEventStream()

    void (async () => {
      let partial: AssistantMessage | undefined
      const finished = new Set<number>()
      try {
        // Already waiting (it came while a tool ran): nothing to ask yet, the steer goes first.
        if (!(await steers.waiting())) {
          const source = await inner(model, context, { ...options, signal: controller.signal })
          const events = source[Symbol.asyncIterator]()
          // The read in flight is kept across a steer that's taken back: asking again would skip its event.
          let reading = events.next()
          while (true) {
            const next = await Promise.race([reading, arrived])
            if (next === ARRIVED) {
              if (await steers.waiting()) break
              // Taken back before it landed: the reply goes on.
              arrived = new Promise((resolve) => {
                wake = () => resolve(ARRIVED)
              })
              continue
            }
            if (next.done) return
            reading = events.next()
            const event = next.value
            if ("partial" in event) partial = event.partial
            if (event.type === "text_end" || event.type === "thinking_end" || event.type === "toolcall_end") {
              finished.add(event.contentIndex)
            }
            out.push(event)
            if (event.type === "done" || event.type === "error") return
          }
          controller.abort()
        }
        const reply = cutReply(model, partial, finished)
        cut.add(reply)
        out.push({
          type: "done",
          reason: reply.stopReason === "toolUse" ? "toolUse" : "stop",
          message: reply,
        })
      } catch (error) {
        out.push({
          type: "error",
          reason: controller.signal.aborted ? "aborted" : "error",
          error: {
            ...cutReply(model, partial, finished),
            stopReason: controller.signal.aborted ? "aborted" : "error",
            errorMessage: error instanceof Error ? error.message : String(error),
          },
        })
      } finally {
        stopListening()
        outer?.removeEventListener("abort", stop)
        out.end()
      }
    })()
    return out
  }
}

/** The reply as far as it had finished: the blocks the model ended. */
function cutReply(
  model: Model<Api>,
  partial: AssistantMessage | undefined,
  finished: Set<number>,
): AssistantMessage {
  const content = (partial?.content ?? []).filter((_, index) => finished.has(index))
  return {
    role: "assistant",
    api: partial?.api ?? model.api,
    provider: partial?.provider ?? model.provider,
    model: partial?.model ?? model.id,
    usage: partial?.usage ?? NO_USAGE,
    timestamp: partial?.timestamp ?? Date.now(),
    content,
    stopReason: content.some((block) => block.type === "toolCall") ? "toolUse" : "stop",
  }
}
