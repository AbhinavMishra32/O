/**
 * Middleware that lets a request through only if it comes from a signed-in user.
 *
 * It reads the bearer token, asks Better Auth which session it belongs to, and
 * stores the user's id on the request. Every route after this can trust
 * `c.get("userId")`, and only ever reads or writes that user's data.
 */
import { createMiddleware } from "hono/factory"
import { auth } from "../auth.ts"
import type { AppEnv } from "./types.ts"

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!session) {
    return c.json({ error: "Not signed in" }, 401)
  }

  c.set("userId", session.user.id)
  await next()
})
