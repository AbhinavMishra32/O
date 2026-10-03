/**
 * Checks a request's JSON body against a Zod schema before the route runs.
 *
 *   app.put("/x", jsonBody(z.object({ key: z.string() })), (c) => {
 *     const { key } = c.req.valid("json")   // typed and already checked
 *   })
 *
 * If the body is wrong, the route never runs and the client gets
 * 400 { error: "<first problem>" }.
 */
import { zValidator } from "@hono/zod-validator"
import type { z } from "zod"

export function jsonBody<Schema extends z.ZodType>(schema: Schema) {
  return zValidator("json", schema, (result, c) => {
    if (!result.success) {
      const firstProblem = result.error.issues[0]?.message ?? "Invalid request"
      return c.json({ error: firstProblem }, 400)
    }
  })
}
