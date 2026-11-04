/**
 * Model providers (Anthropic, OpenAI, …) and this user's API keys.
 *
 *   GET    /api/providers                   catalog + which ones this user has connected
 *   PUT    /api/providers/:provider/key     save an API key   { key }
 *   DELETE /api/providers/:provider/key     forget the key, or sign out of the subscription
 *
 * Keys are encrypted by core before they reach the database. Responses only
 * ever include a hint like "…a1b2", never the key itself.
 */
import { Hono } from "hono"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"

export const providerRoutes = new Hono<AppEnv>()

providerRoutes.get("/", async (c) => {
  const userId = c.get("userId")
  const saved = (await core.models.saved(userId)).map((credential) => ({
    ...credential,
    createdAt: credential.createdAt.getTime(),
  }))
  return c.json({ providers: core.models.providers(), saved })
})

const saveKeyBody = z.object({
  key: z.string().trim().min(1, "API key is required"),
})

providerRoutes.put("/:provider/key", jsonBody(saveKeyBody), async (c) => {
  const { key } = c.req.valid("json")
  await core.models.saveApiKey(c.get("userId"), c.req.param("provider"), key)
  return c.body(null, 204)
})

providerRoutes.delete("/:provider/key", async (c) => {
  await core.models.remove(c.get("userId"), c.req.param("provider"))
  return c.body(null, 204)
})
