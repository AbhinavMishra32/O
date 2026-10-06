/**
 * The live stream: everything happening in your chats, pushed to this device.
 *
 *   GET /api/stream     Server-Sent Events, one connection per device
 *
 * On connect:
 *   1. the saved events this device missed: core.events.after(Last-Event-ID)
 *   2. the replies still being written:    core.events.liveSoFar()
 *   3. then everything new, as it happens:  core.events.subscribe()
 *
 * Saved events are sent with an SSE `id:`, so after a dropped connection the
 * browser reconnects by itself and sends Last-Event-ID; nothing is missed.
 *
 * Uses:    core.events, hono/streaming (streamSSE)
 * Built:   3.4
 */
import { Hono } from "hono"
import type { AppEnv } from "../http/types.ts"

export const streamRoutes = new Hono<AppEnv>()

streamRoutes.get("/", () => {
  throw new Error("not built yet: 3.4")
})
