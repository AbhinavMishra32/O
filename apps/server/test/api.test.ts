/**
 * End-to-end tests for the HTTP API: real routes, real Better Auth, real SQLite
 * (in a temporary folder). The main thing they prove: accounts are separate.
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// Config is read at import time, so point it at a throwaway data folder first.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "server-test-"))
process.env.SECRET_KEY = "test-secret-key-that-is-long-enough-123"
process.env.BETTER_AUTH_SECRET = "test-auth-secret-that-is-long-enough-123"
const { app } = await import("../src/app.ts")

const webOrigin = "http://localhost:5173"

/** Creates an account and returns a function that calls the API as that user. */
async function signUp(email: string) {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: webOrigin },
    body: JSON.stringify({ name: email, email, password: "password123" }),
  })
  expect(response.status).toBe(200)
  const token = response.headers.get("set-auth-token")
  expect(token).toBeTruthy()

  return (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
}

describe("accounts", () => {
  it("lets anyone sign up, and keeps each user's data to themselves", async () => {
    const alice = await signUp("alice@example.com")
    const bob = await signUp("bob@example.com")

    // Alice saves a key…
    expect((await alice("PUT", "/api/providers/anthropic/key", { key: "sk-ant-alice-1234" })).status).toBe(
      204,
    )

    // …she sees it (as a hint only) and gets Anthropic's models.
    const aliceProviders = await (await alice("GET", "/api/providers")).json()
    expect(aliceProviders.saved).toMatchObject([{ provider: "anthropic", hint: "…1234" }])
    expect(JSON.stringify(aliceProviders)).not.toContain("sk-ant-alice")
    const aliceModels = await (await alice("GET", "/api/models")).json()
    expect(aliceModels.models.length).toBeGreaterThan(0)

    // Bob sees none of it.
    const bobProviders = await (await bob("GET", "/api/providers")).json()
    expect(bobProviders.saved).toEqual([])
    const bobModels = await (await bob("GET", "/api/models")).json()
    expect(bobModels.models).toEqual([])
  })

  it("rejects requests without a valid token", async () => {
    expect((await app.request("/api/providers")).status).toBe(401)
    const forged = await app.request("/api/providers", { headers: { Authorization: "Bearer nope" } })
    expect(forged.status).toBe(401)
  })

  it("does not let one user see another user's sign-in", async () => {
    const carol = await signUp("carol@example.com")
    const dave = await signUp("dave@example.com")
    const start = await carol("POST", "/api/logins", { provider: "github-copilot" })
    const { id } = await start.json()

    expect((await dave("GET", `/api/logins/${id}`)).status).toBe(404)
    expect((await carol("GET", `/api/logins/${id}`)).status).toBe(200)
    await carol("DELETE", `/api/logins/${id}`)
  })
})

describe("errors", () => {
  it("explains bad input as JSON", async () => {
    const erin = await signUp("erin@example.com")

    const emptyKey = await erin("PUT", "/api/providers/anthropic/key", { key: "  " })
    expect(emptyKey.status).toBe(400)
    expect(await emptyKey.json()).toEqual({ error: "API key is required" })

    const unknownProvider = await erin("PUT", "/api/providers/nope/key", { key: "abc" })
    expect(await unknownProvider.json()).toEqual({ error: "Unknown provider: nope" })

    const missingLogin = await erin("GET", "/api/logins/does-not-exist")
    expect(missingLogin.status).toBe(404)
  })
})
