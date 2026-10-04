/**
 * End-to-end tests for accounts, keys and sign-ins through the real API.
 * The main thing they prove: accounts are separate.
 */
import { describe, expect, it } from "vitest"
import { app, signUp } from "./helpers.ts"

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
