import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { schema } from "@app/db"
import { describe, expect, it } from "vitest"
import { createCore } from "../src/index.ts"
import { createCipher } from "../src/vault/crypto.ts"

const secretKey = "test-secret-key-that-is-long-enough-123"

function setup() {
  const core = createCore({ dataDir: mkdtempSync(join(tmpdir(), "core-test-")), secretKey })
  core.db.insert(schema.user).values({ id: "u1", name: "Test", email: "t@example.com" }).run()
  core.db.insert(schema.user).values({ id: "u2", name: "Other", email: "o@example.com" }).run()
  return core
}

describe("vault cipher", () => {
  it("round-trips and never stores plaintext", () => {
    const c = createCipher(secretKey)
    const sealed = c.encrypt("sk-ant-secret")
    expect(sealed).not.toContain("sk-ant-secret")
    expect(c.decrypt(sealed)).toBe("sk-ant-secret")
  })

  it("rejects a tampered payload", () => {
    const c = createCipher(secretKey)
    const parts = c.encrypt("hello").split(".")
    parts[3] = Buffer.from("tampered").toString("base64url")
    expect(() => c.decrypt(parts.join("."))).toThrow()
  })
})

describe("models service", () => {
  it("lists providers with featured ones first", () => {
    const core = setup()
    const ids = core.models.providers().map((p) => p.id)
    expect(ids[0]).toBe("anthropic")
    expect(ids.length).toBeGreaterThan(20)
  })

  it("saves an encrypted key and exposes only that provider's models to that user", async () => {
    const core = setup()
    await core.models.saveApiKey("u1", "anthropic", "  sk-ant-abcdefgh1234  ")

    const row = core.db.select().from(schema.providerCredential).get()
    expect(row?.secret).not.toContain("sk-ant")
    expect(row?.hint).toBe("…1234")

    const mine = await core.models.available("u1")
    expect(mine.length).toBeGreaterThan(0)
    expect(new Set(mine.map((m) => m.provider))).toEqual(new Set(["anthropic"]))

    const auth = await core.models.forUser("u1").getAuth("anthropic")
    expect(auth?.auth.apiKey).toBe("sk-ant-abcdefgh1234")

    expect(await core.models.available("u2")).toEqual([])
  })

  it("removes a key", async () => {
    const core = setup()
    await core.models.saveApiKey("u1", "openai", "sk-openai-xyz98765")
    await core.models.remove("u1", "openai")
    expect(core.models.saved("u1")).toEqual([])
  })

  it("stores the default model", () => {
    const core = setup()
    core.settings.setDefaultModel("u1", "anthropic", "claude-sonnet-4-6")
    expect(core.settings.get("u1")).toEqual({
      defaultProvider: "anthropic",
      defaultModel: "claude-sonnet-4-6",
    })
  })
})
