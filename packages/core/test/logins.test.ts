/**
 * Tests for subscription sign-in, using a fake provider "acme" instead of a
 * real one. Each test describes what the fake provider does during sign-in
 * (show a link, ask a question, finish…), and checks what the app would see.
 */
import type { AuthInteraction, MutableModels } from "@earendil-works/pi-ai"
import { describe, expect, it } from "vitest"
import { LoginService } from "../src/models/logins.ts"
import type { ModelsService } from "../src/models/service.ts"

type SignInScript = (interaction: AuthInteraction) => Promise<void>

/** A LoginService whose "acme" provider signs in by running `script`. */
function loginServiceWithFakeProvider(script: SignInScript): LoginService {
  const fakePiModels = {
    getProvider(id: string) {
      if (id !== "acme") {
        return undefined
      }
      return { auth: { oauth: { name: "Acme" } } }
    },
    login(_provider: string, _kind: string, interaction: AuthInteraction) {
      return script(interaction)
    },
  }

  const fakeModelsService = {
    forUser() {
      return fakePiModels as unknown as MutableModels
    },
  }

  return new LoginService(fakeModelsService as unknown as ModelsService, "test-device")
}

/** Let pending promises run, so the background sign-in can move forward. */
function waitABit() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe("subscription sign-in", () => {
  it("shows the link, then the paste box, then connected", async () => {
    let finishSignIn = () => {}
    const logins = loginServiceWithFakeProvider(async (interaction) => {
      const choice = await interaction.prompt({
        type: "select",
        message: "How do you want to sign in?",
        options: [{ id: "browser", label: "Browser" }],
      })
      expect(choice).toBe("browser")

      interaction.notify({ type: "auth_url", url: "https://acme.test/authorize" })

      const pasted = await interaction.prompt({ type: "manual_code", message: "Paste the redirect URL" })
      expect(pasted).toBe("abc")

      await new Promise<void>((resolve) => {
        finishSignIn = resolve
      })
    })

    const { id } = logins.start("alice", "acme")
    await waitABit()
    expect(logins.get("alice", id)).toMatchObject({
      status: "prompt",
      url: "https://acme.test/authorize",
      prompt: { message: "Paste the redirect URL", allowEmpty: false },
    })

    logins.answer("alice", id, "  abc ")
    await waitABit()
    expect(logins.get("alice", id).status).toBe("waiting")

    finishSignIn()
    await waitABit()
    expect(logins.get("alice", id)).toMatchObject({ status: "connected", message: "Acme connected" })
  })

  it("does not let one user see another user's sign-in", async () => {
    const logins = loginServiceWithFakeProvider(async () => {})

    const { id } = logins.start("alice", "acme")

    expect(() => logins.get("bob", id)).toThrow("not found")
  })

  it("hides the paste box when the browser redirect wins", async () => {
    const pasteBox = new AbortController()
    const logins = loginServiceWithFakeProvider(async (interaction) => {
      try {
        await interaction.prompt({ type: "manual_code", message: "Paste", signal: pasteBox.signal })
      } catch {
        // The prompt was cancelled because the browser finished first. That's expected.
      }
    })

    const { id } = logins.start("alice", "acme")
    await waitABit()
    expect(logins.get("alice", id).status).toBe("prompt")

    pasteBox.abort()
    await waitABit()
    expect(logins.get("alice", id).status).toBe("connected")
  })

  it("shows a device code, and can be cancelled", async () => {
    const logins = loginServiceWithFakeProvider(async (interaction) => {
      interaction.notify({
        type: "device_code",
        userCode: "AB-12",
        verificationUri: "https://acme.test/device",
      })
      await new Promise((_resolve, reject) => {
        interaction.signal?.addEventListener("abort", () => reject(new Error("aborted")))
      })
    })

    const { id } = logins.start("alice", "acme")
    await waitABit()
    expect(logins.get("alice", id)).toMatchObject({ status: "waiting", code: "AB-12" })

    logins.cancel("alice", id)
    expect(() => logins.get("alice", id)).toThrow("not found")
  })

  it("shows a short error without URLs or response bodies", async () => {
    const logins = loginServiceWithFakeProvider(async () => {
      throw new Error("Token exchange request failed. url=https://acme.test/token; body=secret\nmore")
    })

    const { id } = logins.start("alice", "acme")
    await waitABit()

    expect(logins.get("alice", id)).toMatchObject({
      status: "error",
      message: "Token exchange request failed.",
    })
  })

  it("refuses providers without subscription sign-in", () => {
    const logins = loginServiceWithFakeProvider(async () => {})

    expect(() => logins.start("alice", "nope")).toThrow("not available")
  })
})
