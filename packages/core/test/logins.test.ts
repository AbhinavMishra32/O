import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openDb, schema } from "@app/db"
import type { AuthInteraction, MutableModels } from "@earendil-works/pi-ai"
import { describe, expect, it, vi } from "vitest"
import { createLoginService } from "../src/models/logins.ts"
import { createCredentialStore } from "../src/vault/credential-store.ts"
import { createCipher } from "../src/vault/crypto.ts"

/** A stand-in for pi's Models whose OAuth login runs the given script. */
function fakeModels(script: (i: AuthInteraction) => Promise<void>) {
  return {
    getProvider: (id: string) => (id === "acme" ? { auth: { oauth: { name: "Acme" } } } : undefined),
    login: (_id: string, _kind: string, interaction: AuthInteraction) => script(interaction),
  } as unknown as MutableModels
}

const settle = () => new Promise((r) => setTimeout(r, 0))

describe("login service", () => {
  it("walks through browser link, paste box and success", async () => {
    let finish!: () => void
    const logins = createLoginService(
      () =>
        fakeModels(async (i) => {
          expect(
            await i.prompt({ type: "select", message: "How?", options: [{ id: "browser", label: "B" }] }),
          ).toBe("browser")
          i.notify({ type: "auth_url", url: "https://acme.test/authorize" })
          const code = await i.prompt({ type: "manual_code", message: "Paste the redirect URL" })
          expect(code).toBe("abc")
          await new Promise<void>((r) => {
            finish = r
          })
        }),
      () => "device-1",
    )

    const { id } = logins.start("u1", "acme")
    await settle()
    expect(logins.get("u1", id)).toMatchObject({
      status: "prompt",
      url: "https://acme.test/authorize",
      prompt: { message: "Paste the redirect URL", allowEmpty: false },
    })
    expect(() => logins.get("u2", id)).toThrow("not found")

    logins.answer("u1", id, "  abc ")
    await settle()
    expect(logins.get("u1", id).status).toBe("waiting")
    finish()
    await settle()
    expect(logins.get("u1", id)).toMatchObject({ status: "connected", message: "Acme connected" })
  })

  it("drops the paste box when the browser callback wins", async () => {
    const box = new AbortController()
    const logins = createLoginService(
      () =>
        fakeModels(async (i) => {
          await i.prompt({ type: "manual_code", message: "Paste", signal: box.signal }).catch(() => {})
        }),
      () => "device-1",
    )
    const { id } = logins.start("u1", "acme")
    await settle()
    expect(logins.get("u1", id).status).toBe("prompt")
    box.abort()
    await settle()
    expect(logins.get("u1", id).status).toBe("connected")
  })

  it("shows device codes, reports errors and cancels", async () => {
    const logins = createLoginService(
      () =>
        fakeModels(async (i) => {
          i.notify({ type: "device_code", userCode: "AB-12", verificationUri: "https://acme.test/device" })
          await new Promise((_, reject) =>
            i.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
          )
        }),
      () => "device-1",
    )
    const { id } = logins.start("u1", "acme")
    await settle()
    expect(logins.get("u1", id)).toMatchObject({ status: "waiting", code: "AB-12" })
    logins.cancel("u1", id)
    expect(() => logins.get("u1", id)).toThrow()

    const failing = createLoginService(
      () =>
        fakeModels(async () => {
          throw new Error("Token exchange request failed. url=https://acme.test/token; body=secret\nmore")
        }),
      () => "device-1",
    )
    const flow = failing.start("u1", "acme")
    await settle()
    expect(failing.get("u1", flow.id)).toMatchObject({
      status: "error",
      message: "Token exchange request failed.",
    })
    expect(() => failing.start("u1", "nope")).toThrow("not available")
  })
})

describe("credential store", () => {
  it("leaves the credential alone when modify returns undefined", async () => {
    const db = openDb(mkdtempSync(join(tmpdir(), "core-test-")))
    db.insert(schema.user).values({ id: "u1", name: "T", email: "t@example.com" }).run()
    const store = createCredentialStore(db, createCipher("test-secret-key-that-is-long-enough-123"), "u1")
    await store.modify("acme", async () => ({ type: "api_key", key: "sk-123456789" }))
    const fn = vi.fn(async () => undefined)
    expect(await store.modify("acme", fn)).toMatchObject({ key: "sk-123456789" })
    expect(await store.read("acme")).toMatchObject({ key: "sk-123456789" })
  })
})
