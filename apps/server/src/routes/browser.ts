/**
 * A chat's browser: watching it, and using it yourself (5.7).
 *
 *   GET    /api/chats/:chatId/browser              watch it live: Server-Sent Events, each `data:` one
 *                                                  BrowserViewEvent as JSON (its tabs, a frame of a tab, the
 *                                                  agent's pointer), until you close it. With ?viewer=<random id>,
 *                                                  each frame has an `id:` the viewer says it got
 *   GET    /api/chats/:chatId/browser/film/:piece  a file of a page the agent used, by its fingerprint
 *   POST   /api/browser-seen                       { viewer, frame }: it got that frame
 *   DELETE /api/chats/:chatId/browser/tabs/:tabId  close one of its tabs
 *   POST   /api/chats/:chatId/browser/input        { events: BrowserInput[] }: you, having taken it over
 *   POST   /api/chats/:chatId/browser/go           { url } or { back: true }: you go somewhere on its current tab
 *   POST   /api/chats/:chatId/browser/save         you hand it back: its sign-ins are kept
 *
 * The live picture goes at the pace the viewer takes it: at most FRAMES_AHEAD
 * frames they haven't said they got, and while those are on their way only
 * the newest frame waits. So a slow line, or a page that redraws all the time,
 * gets fewer frames, never old ones.
 *
 * Watching never starts the computer: if it's off, there's nothing to see
 * (409). Closing the stream cancels browser.view on the computer, which stops
 * the screencast when nobody else is watching.
 *
 * Uses:    core.chats, core.computers, core.hub, hono/streaming
 * Used by: app.ts, routes/chats.ts (closeBrowser)
 * Built:   5.7
 */
import { ConflictError, NotFoundError } from "@app/core"
import { Hono } from "hono"
import { type SSEStreamingApi, streamSSE } from "hono/streaming"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"

const KEEP_ALIVE_MS = 20_000

/** Frames on their way that the viewer hasn't said they got. */
const FRAMES_AHEAD = 2

/** No word from the viewer for this long: the next frame goes anyway, so a lost word never stops the picture. */
const SEEN_WAIT_MS = 2_000

/** A viewer's id: random, made by their browser for one stream. */
const VIEWER_ID = /^[A-Za-z0-9-]{16,64}$/

/** The viewers watching now, by their id: what they say they got goes to their stream. */
const viewers = new Map<string, (frame: number) => void>()

const point = z.object({ x: z.number().finite(), y: z.number().finite(), t: z.number().finite() })
const inputBody = z.object({
  events: z
    .array(
      z.discriminatedUnion("type", [
        point.extend({ type: z.enum(["move", "down", "up"]) }),
        point.extend({ type: z.literal("wheel"), dx: z.number().finite(), dy: z.number().finite() }),
        z.object({ type: z.literal("key"), key: z.string().min(1).max(40), t: z.number().finite() }),
        z.object({ type: z.literal("text"), text: z.string().min(1).max(500), t: z.number().finite() }),
      ]),
    )
    .min(1)
    .max(400),
})

export const browserRoutes = new Hono<AppEnv>()

browserRoutes.get("/", async (c) => {
  const chatId = c.req.param("chatId") ?? ""
  const userId = c.get("userId")
  const computerId = await runningComputerOf(userId, chatId)
  const viewer = c.req.query("viewer")
  const counted = viewer !== undefined && VIEWER_ID.test(viewer) && !viewers.has(viewer) ? viewer : null

  return streamSSE(c, async (stream) => {
    const closed = new AbortController()
    stream.onAbort(() => closed.abort())
    const sender = new FrameSender(stream, counted !== null)
    if (counted !== null) viewers.set(counted, (frame) => sender.seen(frame))
    const keepAlive = setInterval(() => {
      stream.write(": keep-alive\n\n")
    }, KEEP_ALIVE_MS)
    try {
      await core.hub.request(
        userId,
        computerId,
        "browser.view",
        { session: chatId },
        {
          signal: closed.signal,
          // Each chunk is already one event as JSON.
          onChunk: (event) => sender.send(event),
        },
      )
    } catch {
      // You closed it ("cancelled"), or the computer went away ("offline"): either way, it's over.
    } finally {
      clearInterval(keepAlive)
      sender.stop()
      if (counted !== null) viewers.delete(counted)
    }
  })
})

/**
 * POST /api/browser-seen { viewer, frame }: the viewer got that frame (its `id:`). Before sign-in, so it costs no
 * session lookup: the viewer's random id is the proof, and all it can do is let the next frame go.
 */
export const browserSeenRoute = new Hono<AppEnv>()

browserSeenRoute.post(
  "/",
  jsonBody(z.object({ viewer: z.string().regex(VIEWER_ID), frame: z.number().int().nonnegative() })),
  (c) => {
    const { viewer, frame } = c.req.valid("json")
    viewers.get(viewer)?.(frame)
    return c.body(null, 204)
  },
)

/** Its fingerprint is its name, so it never changes. Only ever read by the app: opened by itself, it can do nothing. */
browserRoutes.get("/film/:piece", async (c) => {
  const found = await core.films.load(c.get("userId"), c.req.param("chatId") ?? "", c.req.param("piece"))
  if (found === null) throw new NotFoundError("That piece of a page isn't here.")
  return c.body(new Uint8Array(found.data), 200, {
    "Content-Type": found.type,
    ...(found.gzip ? { "Content-Encoding": "gzip" } : {}),
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "X-Content-Type-Options": "nosniff",
  })
})

browserRoutes.delete("/tabs/:tabId", async (c) => {
  const chatId = c.req.param("chatId") ?? ""
  const userId = c.get("userId")
  const computerId = await runningComputerOf(userId, chatId)
  await core.hub.request(userId, computerId, "browser.closeTab", {
    session: chatId,
    tab: c.req.param("tabId"),
  })
  return c.body(null, 204)
})

browserRoutes.post("/input", jsonBody(inputBody), async (c) => {
  c.header("Cache-Control", "no-store")
  const chatId = c.req.param("chatId") ?? ""
  const userId = c.get("userId")
  const computerId = await runningComputerOf(userId, chatId)
  await core.hub.request(userId, computerId, "browser.input", {
    session: chatId,
    events: c.req.valid("json").events,
  })
  return c.body(null, 204)
})

const goBody = z.union([
  z.object({
    url: z
      .string()
      .url()
      .max(2000)
      .regex(/^https?:\/\//i),
  }),
  z.object({ back: z.literal(true) }),
])

browserRoutes.post("/go", jsonBody(goBody), async (c) => {
  const chatId = c.req.param("chatId") ?? ""
  const userId = c.get("userId")
  const computerId = await runningComputerOf(userId, chatId)
  await core.hub.request(userId, computerId, "browser.go", { session: chatId, ...c.req.valid("json") })
  return c.body(null, 204)
})

browserRoutes.post("/save", async (c) => {
  const chatId = c.req.param("chatId") ?? ""
  const userId = c.get("userId")
  const computerId = await runningComputerOf(userId, chatId)
  await core.hub.request(userId, computerId, "browser.save", { session: chatId })
  return c.body(null, 204)
})

/** A frame event as the computer sends it (JSON.stringify of a BrowserFrame: type, then tab, first). */
const FRAME = /^\{"type":"frame","tab":"([^"]*)"/

/**
 * One viewer's stream. Tab lists and the pointer go at once, in order; of each tab's frames only the newest waits.
 * Counted (the viewer says what they got): a frame goes while fewer than FRAMES_AHEAD are unconfirmed. Not counted
 * (an older client): a frame goes as soon as the last write is through.
 */
class FrameSender {
  private events: string[] = []
  private frames = new Map<string, string>()
  private writing = false
  private stopped = false
  /** The last frame sent, and the last the viewer said they got. */
  private sent = 0
  private got = 0
  private lastWordAt = Date.now()
  private wait: ReturnType<typeof setTimeout> | null = null

  private stream: SSEStreamingApi
  private counted: boolean

  constructor(stream: SSEStreamingApi, counted: boolean) {
    this.stream = stream
    this.counted = counted
  }

  send(event: string): void {
    const tab = FRAME.exec(event)?.[1]
    if (tab === undefined) {
      this.events.push(event)
    } else {
      this.frames.delete(tab)
      this.frames.set(tab, event)
    }
    void this.pump()
  }

  seen(frame: number): void {
    if (frame > this.sent) return
    this.got = Math.max(this.got, frame)
    this.lastWordAt = Date.now()
    void this.pump()
  }

  stop(): void {
    this.stopped = true
    if (this.wait !== null) clearTimeout(this.wait)
  }

  private frameMayGo(): boolean {
    return (
      !this.counted || this.sent - this.got < FRAMES_AHEAD || Date.now() - this.lastWordAt >= SEEN_WAIT_MS
    )
  }

  private async pump(): Promise<void> {
    if (this.writing) return
    this.writing = true
    try {
      while (!this.stopped && !this.stream.aborted) {
        const event = this.events.shift()
        if (event !== undefined) {
          await this.stream.writeSSE({ data: event })
          continue
        }
        if (this.frames.size === 0) return
        if (!this.frameMayGo()) {
          // Waiting for the viewer's word; without it, the frame goes after SEEN_WAIT_MS.
          if (this.wait === null) {
            this.wait = setTimeout(() => {
              this.wait = null
              void this.pump()
            }, SEEN_WAIT_MS)
          }
          return
        }
        if (this.counted && this.sent - this.got >= FRAMES_AHEAD) this.lastWordAt = Date.now()
        const [tab, frame] = this.frames.entries().next().value as [string, string]
        this.frames.delete(tab)
        this.sent += 1
        await this.stream.writeSSE(this.counted ? { data: frame, id: String(this.sent) } : { data: frame })
      }
    } finally {
      this.writing = false
    }
  }
}

/** The user's computer, for one of their own chats; 409 when it's off. */
async function runningComputerOf(userId: string, chatId: string): Promise<string> {
  await core.chats.get(userId, chatId)
  const cloud = await core.computers.cloud(userId)
  if (!core.hub.isOnline(userId, cloud.id)) {
    throw new ConflictError("The browser is off.")
  }
  return cloud.id
}

/** Closes a chat's browser, when the chat is deleted. If the computer is off, it's closed already. */
export async function closeBrowser(userId: string, chatId: string): Promise<void> {
  const cloud = await core.computers.cloud(userId)
  if (core.hub.isOnline(userId, cloud.id)) {
    await core.hub.request(userId, cloud.id, "browser.closeSession", { session: chatId })
  }
}
