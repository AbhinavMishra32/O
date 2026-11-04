import { describe, expect, it } from "vitest"
import { Cipher } from "../src/vault/cipher.ts"
import { UserCredentialStore } from "../src/vault/credential-store.ts"
import { createTestCore, TEST_SECRET_KEY } from "./helpers.ts"

describe("cipher", () => {
  it("encrypts so the secret can't be read, and decrypts it back", () => {
    const cipher = new Cipher(TEST_SECRET_KEY)

    const stored = cipher.encrypt("sk-ant-secret")

    expect(stored).not.toContain("sk-ant-secret")
    expect(stored.startsWith("v1.")).toBe(true)
    expect(cipher.decrypt(stored)).toBe("sk-ant-secret")
  })

  it("gives a different result every time, even for the same secret", () => {
    const cipher = new Cipher(TEST_SECRET_KEY)

    expect(cipher.encrypt("same")).not.toBe(cipher.encrypt("same"))
  })

  it("refuses to decrypt data that was tampered with", () => {
    const cipher = new Cipher(TEST_SECRET_KEY)
    const parts = cipher.encrypt("hello").split(".")
    parts[3] = Buffer.from("tampered").toString("base64url")

    expect(() => cipher.decrypt(parts.join("."))).toThrow()
  })
})

describe("credential store", () => {
  it("only sees its own user's credentials", async () => {
    const core = await createTestCore()
    const cipher = new Cipher(TEST_SECRET_KEY)
    const aliceStore = new UserCredentialStore(core.db, cipher, "alice")
    const bobStore = new UserCredentialStore(core.db, cipher, "bob")

    await aliceStore.modify("anthropic", async () => {
      return { type: "api_key", key: "sk-alice-123456" }
    })

    expect(await aliceStore.read("anthropic")).toEqual({ type: "api_key", key: "sk-alice-123456" })
    expect(await bobStore.read("anthropic")).toBeUndefined()
    expect(await bobStore.list()).toEqual([])
  })

  it("leaves the credential as it is when modify's change returns undefined", async () => {
    const core = await createTestCore()
    const store = new UserCredentialStore(core.db, new Cipher(TEST_SECRET_KEY), "alice")
    await store.modify("anthropic", async () => {
      return { type: "api_key", key: "sk-alice-123456" }
    })

    const result = await store.modify("anthropic", async () => undefined)

    expect(result).toEqual({ type: "api_key", key: "sk-alice-123456" })
    expect(await store.read("anthropic")).toEqual({ type: "api_key", key: "sk-alice-123456" })
  })
})
