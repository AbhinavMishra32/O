/**
 * Shared setup for API tests: the real app (real routes, real Better Auth)
 * on a throwaway Postgres in memory.
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect } from "vitest"

// Config is read when the app is imported, so point it at a temporary folder first.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "server-test-"))
process.env.DATABASE_URL = "memory:"
process.env.SECRET_KEY = "test-secret-key-that-is-long-enough-123"
process.env.BETTER_AUTH_SECRET = "test-auth-secret-that-is-long-enough-123"

export const { app } = await import("../src/app.ts")

/** The same core the app uses, for driving things the API can't reach yet. */
export const { core } = await import("../src/core.ts")

/** Calls the API as one signed-in user. */
export type ApiCaller = (
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
) => Promise<Response>

/** Creates an account, and returns a function that calls the API as that user. */
export async function signUp(email: string, name = email): Promise<ApiCaller> {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
    body: JSON.stringify({ name, email, password: "password123" }),
  })
  expect(response.status).toBe(200)

  const token = response.headers.get("set-auth-token")
  expect(token).toBeTruthy()

  return async (method, path, body, extraHeaders) => {
    const headers: Record<string, string> = { ...extraHeaders, Authorization: `Bearer ${token}` }
    let jsonBody: string | undefined
    if (body !== undefined) {
      headers["Content-Type"] = "application/json"
      jsonBody = JSON.stringify(body)
    }
    return app.request(path, { method, headers, body: jsonBody })
  }
}
