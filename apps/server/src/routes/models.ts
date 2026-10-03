/**
 * The models this user can use right now: every model from every provider
 * they've connected (by API key or subscription).
 *
 *   GET /api/models
 */
import { Hono } from "hono"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"

export const modelRoutes = new Hono<AppEnv>()

modelRoutes.get("/", async (c) => {
  const models = await core.models.available(c.get("userId"))
  return c.json({ models })
})
