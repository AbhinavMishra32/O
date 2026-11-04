/**
 * Per-user preferences.
 *
 *   GET /api/settings                  { defaultProvider, defaultModel }
 *   PUT /api/settings/default-model    { provider, model }   new agents start with this
 */
import { Hono } from "hono"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"

export const settingsRoutes = new Hono<AppEnv>()

settingsRoutes.get("/", async (c) => {
  return c.json(await core.settings.get(c.get("userId")))
})

const defaultModelBody = z.object({
  provider: z.string().min(1, "provider is required"),
  model: z.string().min(1, "model is required"),
})

settingsRoutes.put("/default-model", jsonBody(defaultModelBody), async (c) => {
  const { provider, model } = c.req.valid("json")
  await core.settings.setDefaultModel(c.get("userId"), provider, model)
  return c.body(null, 204)
})
