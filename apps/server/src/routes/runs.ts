/**
 * Runs: one turn of an agent answering.
 *
 *   GET  /api/runs/active        your runs still queued or running ("Working…")
 *   POST /api/runs/:id/cancel    Stop. Closing the app doesn't stop a run; only this does.
 *
 * Uses:    core.runs, core.runner
 * Built:   3.5 (active in 3.6)
 */
import { Hono } from "hono"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"

export const runRoutes = new Hono<AppEnv>()

runRoutes.get("/active", (c) => {
  const runs = core.runs.active(c.get("userId"))
  return c.json({ runs })
})

runRoutes.post("/:id/cancel", (c) => {
  core.runner.cancel(c.get("userId"), c.req.param("id"))
  return c.body(null, 204)
})
