import { schema } from "@app/db"
import { describe, expect, it } from "vitest"
import { Cipher } from "../src/vault/cipher.ts"
import { UserCredentialStore } from "../src/vault/credential-store.ts"
import { createTestCore, TEST_SECRET_KEY } from "./helpers.ts"

describe("models", () => {
  it("lists providers with the featured ones first", async () => {
    const core = await createTestCore()

    const ids = core.models.providers().map((provider) => provider.id)

    expect(ids[0]).toBe("anthropic")
    expect(ids[1]).toBe("openai")
    expect(ids.length).toBeGreaterThan(20)
  })

  it("saves an API key encrypted, and only that user can use it", async () => {
    const core = await createTestCore()

    await core.models.saveApiKey("alice", "anthropic", "  sk-ant-abcdefgh1234  ")

    const row = (await core.db.select().from(schema.providerCredential).limit(1))[0]
    expect(row?.secret).not.toContain("sk-ant")
    expect(row?.hint).toBe("…1234")

    const aliceModels = await core.models.available("alice")
    const aliceProviders = new Set(aliceModels.map((model) => model.provider))
    expect(aliceProviders).toEqual(new Set(["anthropic"]))

    const auth = await core.models.forUser("alice").getAuth("anthropic")
    expect(auth?.auth.apiKey).toBe("sk-ant-abcdefgh1234")

    expect(await core.models.available("bob")).toEqual([])
  })

  it("rejects unknown providers and empty keys", async () => {
    const core = await createTestCore()

    await expect(core.models.saveApiKey("alice", "nope", "abc")).rejects.toThrow("Unknown provider")
    await expect(core.models.saveApiKey("alice", "anthropic", "   ")).rejects.toThrow("empty")
  })

  it("only lists the OpenAI models a ChatGPT sign-in can run", async () => {
    const core = await createTestCore()
    const aliceStore = new UserCredentialStore(core.db, new Cipher(TEST_SECRET_KEY), "alice")
    const oneHourFromNow = Date.now() + 60 * 60 * 1000
    await aliceStore.modify("openai", async () => {
      return { type: "oauth", access: "chatgpt-token", refresh: "refresh-token", expires: oneHourFromNow }
    })

    const models = await core.models.available("alice")
    const ids = models.map((model) => model.id)

    expect(ids).toContain("gpt-6.3-astra")
    // They fail with a ChatGPT account, though OpenAI still has them.
    expect(ids).not.toContain("gpt-5.5")
    expect(ids).not.toContain("gpt-4.1")
    expect(ids).not.toContain("gpt-5.4-mini")
  })

  it("lists every OpenAI model with an API key", async () => {
    const core = await createTestCore()
    await core.models.saveApiKey("alice", "openai", "sk-openai-xyz98765")

    const models = await core.models.available("alice")
    const ids = models.map((model) => model.id)

    expect(ids).toContain("gpt-5.5")
    expect(ids).toContain("gpt-4.1")
    expect(ids).toContain("gpt-5.4-mini")
  })

  it("removes a key", async () => {
    const core = await createTestCore()
    await core.models.saveApiKey("alice", "openai", "sk-openai-xyz98765")

    await core.models.remove("alice", "openai")

    expect(await core.models.saved("alice")).toEqual([])
  })
})

describe("settings", () => {
  it("stores the default model per user", async () => {
    const core = await createTestCore()

    await core.settings.setDefaultModel("alice", "anthropic", "claude-sonnet-4-6")
    await core.settings.setDefaultModel("alice", "openai", "gpt-5")

    expect(await core.settings.get("alice")).toEqual({ defaultProvider: "openai", defaultModel: "gpt-5" })
    expect(await core.settings.get("bob")).toEqual({ defaultProvider: null, defaultModel: null })
  })
})
