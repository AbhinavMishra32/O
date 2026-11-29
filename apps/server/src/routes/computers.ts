/**
 * Your computers.
 *
 *   GET  /api/computers               every computer you have, and which are connected now
 *   POST /api/computers/cloud/start   start your cloud computer (made the first time), wait until it's connected
 *   POST /api/computers/cloud/stop    stop it; its disk stays
 *
 * Agents start the cloud computer by themselves when they use it (5.5); these
 * are for the Computers page (5.9) and for trying it out.
 *
 * Uses:    core.computers, core.machines, core.hub
 * Built:   5.4
 */
import { Hono } from "hono"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"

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
