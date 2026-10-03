/**
 * Subscription sign-in: use a ChatGPT, Claude or GitHub Copilot plan instead of an API key.
 *
 * The OAuth flow runs here on the server (see core's models/logins.ts). The app
 * starts it, then asks every second how it's going and shows what to do next:
 * open a link, type a code, or paste a URL.
 *
 *   POST   /api/logins               start         { provider }  → state
 *   GET    /api/logins/:id           current state (polled by the app)
 *   POST   /api/logins/:id/answer    send what the user typed     { value }
 *   DELETE /api/logins/:id           cancel
 */
import { Hono } from "hono"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"

export const loginRoutes = new Hono<AppEnv>()

const startBody = z.object({
  provider: z.string().min(1, "provider is required"),
})

loginRoutes.post("/", jsonBody(startBody), (c) => {
  const { provider } = c.req.valid("json")
  const state = core.logins.start(c.get("userId"), provider)
  return c.json(state, 201)
})

loginRoutes.get("/:id", (c) => {
  return c.json(core.logins.get(c.get("userId"), c.req.param("id")))
})

// An empty string is allowed: for Copilot it means "github.com, not an Enterprise server".
const answerBody = z.object({
  value: z.string(),
})

loginRoutes.post("/:id/answer", jsonBody(answerBody), (c) => {
  const { value } = c.req.valid("json")
  core.logins.answer(c.get("userId"), c.req.param("id"), value)
  return c.body(null, 204)
})

loginRoutes.delete("/:id", (c) => {
  core.logins.cancel(c.get("userId"), c.req.param("id"))
  return c.body(null, 204)
})
