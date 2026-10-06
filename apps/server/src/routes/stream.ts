/**
 * The live stream: everything happening in your chats, pushed to this device.
 *
 *   GET /api/stream     Server-Sent Events, one connection per device
 *                       header Last-Event-ID: 41   when reconnecting
 *
 * Each SSE message's `data:` is one event as JSON: AG-UI streaming events
 * (a reply being written) and our saved events (messages, run changes).
 * Saved events also carry an `id:`, the event's id in the log.
 *
 * What a device gets (core.events.follow does the work):
 *   1. the saved events after its Last-Event-ID, if it sent one (what it missed)
 *   2. the replies still being written, from their START
 *   3. then everything new, as it happens
 *
 * A comment line every 20 seconds keeps idle connections from being cut by
 * proxies. Closing the connection just stops the stream: runs keep going.
 *
 * Uses:    core.events (follow), hono/streaming (streamSSE)
 * Built:   3.4
 */
import type { StreamEvent } from "@app/protocol"
import { Hono } from "hono"
import { type SSEMessage, streamSSE } from "hono/streaming"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"

const KEEP_ALIVE_MS = 20_000

export const streamRoutes = new Hono<AppEnv>()

streamRoutes.get("/", (c) => {
  const userId = c.get("userId")
  const lastId = lastEventIdOf(c.req.header("Last-Event-ID"))

  return streamSSE(c, async (stream) => {
    const closed = new AbortController()
    stream.onAbort(() => closed.abort())

    const keepAlive = setInterval(() => {
      stream.write(": keep-alive\n\n")
    }, KEEP_ALIVE_MS)

    try {
      for await (const event of core.events.follow(userId, lastId, closed.signal)) {
        await stream.writeSSE(toSSEMessage(event))
      }
    } finally {
      clearInterval(keepAlive)
    }
  })
})

/** The Last-Event-ID header as a number; null when there's none (a first connect). */
function lastEventIdOf(header: string | undefined): number | null {
  if (header === undefined) {
    return null
  }
  const lastId = Number(header)
  if (!Number.isInteger(lastId) || lastId < 0) {
    return null
  }
  return lastId
}

/** Saved events get an SSE id, so the client can say where it left off. Live ones don't. */
function toSSEMessage(event: StreamEvent): SSEMessage {
  const data = JSON.stringify(event)
  if ("id" in event) {
    return { id: String(event.id), data }
  }
  return { data }
}
