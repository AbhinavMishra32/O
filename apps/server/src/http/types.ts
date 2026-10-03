/**
 * What a route can read from the request context once `requireUser` has run:
 *   const userId = c.get("userId")
 */
export type AppEnv = {
  Variables: {
    userId: string
  }
}
