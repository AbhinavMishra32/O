/**
 * Runs: one turn of an agent answering.
 *
 *   POST /api/runs/:id/cancel    Stop. Closing the app doesn't stop a run; only this does.
 *
 * Uses:    core.runner
 * Built:   3.5
 */
import { Hono } from "hono"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"

export const runRoutes = new Hono<AppEnv>()

runRoutes.post("/:id/cancel", (c) => {
  core.runner.cancel(c.get("userId"), c.req.param("id"))
  return c.body(null, 204)
})
