/**
 * Turns an error thrown anywhere in a route into a JSON response.
 *
 *   InvalidRequestError  → 400, message shown to the user
 *   NotFoundError        → 404, message shown to the user
 *   ConflictError        → 409, message shown to the user
 *   HTTPException        → its own status (e.g. malformed JSON)
 *   anything else        → 500 "Something went wrong", details only in the server log
 */
import { ConflictError, InvalidRequestError, NotFoundError } from "@app/core"
import type { Context } from "hono"
import { HTTPException } from "hono/http-exception"

export function handleError(error: Error, c: Context) {
  if (error instanceof InvalidRequestError) {
    return c.json({ error: error.message }, 400)
  }
  if (error instanceof NotFoundError) {
    return c.json({ error: error.message }, 404)
  }
  if (error instanceof ConflictError) {
    return c.json({ error: error.message }, 409)
  }
  if (error instanceof HTTPException) {
    return c.json({ error: error.message }, error.status)
  }

  console.error(error)
  return c.json({ error: "Something went wrong" }, 500)
}
