/**
 * Your computers.
 *
 *   GET  /api/computers               every computer you have, and which are connected now
 *   POST /api/computers/cloud/start   start your cloud computer (made the first time), wait until it's connected
 *   POST /api/computers/cloud/stop    stop it; its disk stays
 *   GET  /api/computers/cloud/browser/:agentId/view
 *                                     watch an agent's browser live (5.7): Server-Sent Events, each
 *                                     `data:` one BrowserFrame as JSON, until you close it
 *
 * Agents start the cloud computer by themselves when they use it (5.5); these
 * are for the Computers page (5.9) and for trying it out.
 *
 * Watching never starts the computer: if it's off, there's nothing to see
 * (409). Closing the stream cancels browser.view on the computer, which stops
 * the screencast when nobody else is watching.
 *
 * Uses:    core.computers, core.machines, core.hub, core.agents, hono/streaming
 * Built:   5.4 · the live view 5.7
 */
import { ConflictError } from "@app/core"
import { Hono } from "hono"
import { streamSSE } from "hono/streaming"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"

const KEEP_ALIVE_MS = 20_000

export const computerRoutes = new Hono<AppEnv>()

computerRoutes.get("/", async (c) => {
  const userId = c.get("userId")
  const computers = []
  for (const computer of await core.computers.list(userId)) {
    computers.push({ ...computer, online: core.hub.isOnline(userId, computer.id) })
  }
  return c.json(computers)
})

computerRoutes.post("/cloud/start", async (c) => {
  const userId = c.get("userId")
  const computer = await core.machines.ensureRunning(userId)
  return c.json({ ...computer, online: true })
})

computerRoutes.post("/cloud/stop", async (c) => {
  await core.machines.stop(c.get("userId"))
  return c.body(null, 204)
})

computerRoutes.get("/cloud/browser/:agentId/view", async (c) => {
  const userId = c.get("userId")
  const agentId = c.req.param("agentId")
  await core.agents.checkOwnership(userId, agentId)

  const cloud = await core.computers.cloud(userId)
  if (!core.hub.isOnline(userId, cloud.id)) {
    throw new ConflictError("Your cloud computer is off.")
  }

  return streamSSE(c, async (stream) => {
    const closed = new AbortController()
    stream.onAbort(() => closed.abort())

    const keepAlive = setInterval(() => {
      stream.write(": keep-alive\n\n")
    }, KEEP_ALIVE_MS)

    try {
      await core.hub.request(
        userId,
        cloud.id,
        "browser.view",
        { agent: agentId },
        {
          signal: closed.signal,
          // Each chunk is already one frame as JSON.
          onChunk: (frame) => {
            void stream.writeSSE({ data: frame })
          },
        },
      )
    } catch {
      // You closed it ("cancelled"), or the computer went away ("offline"): either way, it's over.
    } finally {
      clearInterval(keepAlive)
    }
  })
})
