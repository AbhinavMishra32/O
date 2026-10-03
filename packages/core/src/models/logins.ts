import { randomUUID } from "node:crypto"
import type { AuthEvent, AuthPrompt, MutableModels } from "@earendil-works/pi-ai"
import { InvalidRequestError, NotFoundError } from "../errors.ts"

export interface LoginState {
  id: string
  provider: string
  status: "starting" | "waiting" | "prompt" | "connected" | "error" | "cancelled"
  message: string
  /** A page the user has to open: the sign-in page, or where to type a device code. */
  url?: string
  /** A device code to type on `url` (GitHub Copilot). */
  code?: string
  /** Set while the flow is waiting for the user to type something. */
  prompt?: { message: string; placeholder?: string; allowEmpty: boolean }
}

interface Flow {
  userId: string
  state: LoginState
  controller: AbortController
  answer?: { resolve(value: string): void; reject(error: Error): void }
  expires: number
}

const FLOW_TTL_MS = 15 * 60_000

/**
 * Runs pi's OAuth flows on the server and exposes them as pollable state, so any
 * client (desktop, web, phone) can drive a sign-in. pi persists the resulting
 * credential through the user's vault-backed credential store.
 */
export function createLoginService(
  modelsFor: (userId: string) => MutableModels,
  /** Stable ID of this server install. OpenAI's ChatGPT sign-in sends it as the host ID. */
  getDeviceId: () => string,
) {
  const flows = new Map<string, Flow>()

  const sweep = () => {
    const now = Date.now()
    for (const [id, flow] of flows) if (flow.expires < now) cancel(flow.userId, id)
  }

  function update(flow: Flow, next: Omit<LoginState, "id" | "provider">) {
    flow.state = { id: flow.state.id, provider: flow.state.provider, ...next }
  }

  function announce(flow: Flow, event: AuthEvent) {
    if (event.type === "auth_url") {
      update(flow, {
        status: "waiting",
        url: event.url,
        message: event.instructions ?? "Finish signing in in your browser.",
      })
    } else if (event.type === "device_code") {
      update(flow, {
        status: "waiting",
        url: event.verificationUri,
        code: event.userCode,
        message: "Enter this code in your browser to finish signing in.",
      })
    } else {
      // Progress text keeps whatever link, code or paste box is already showing.
      const { id: _id, provider: _provider, ...rest } = flow.state
      update(flow, { ...rest, message: event.message })
    }
  }

  function ask(flow: Flow, prompt: AuthPrompt): Promise<string> {
    // The only select is "browser or headless?". Browser login keeps a paste fallback, so pick it.
    if (prompt.type === "select") return Promise.resolve(prompt.options[0]?.id ?? "")

    return new Promise<string>((resolve, reject) => {
      const settle =
        <T>(fn: (value: T) => void) =>
        (value: T) => {
          if (flow.answer === entry) flow.answer = undefined
          prompt.signal?.removeEventListener("abort", abandon)
          fn(value)
        }
      // Claude and ChatGPT race a paste box against a localhost callback and abort the box when the callback wins.
      const abandon = () => {
        settle(reject)(new Error("Sign-in completed in the browser"))
        update(flow, { status: "waiting", message: "Finishing sign-in…" })
      }
      const entry = { resolve: settle(resolve), reject: settle(reject) }
      flow.answer = entry
      prompt.signal?.addEventListener("abort", abandon, { once: true })
      update(flow, {
        status: "prompt",
        message: flow.state.message,
        url: flow.state.url,
        code: flow.state.code,
        // A blank answer only means something for free text (Copilot: blank = github.com).
        prompt: {
          message: prompt.message,
          placeholder: prompt.placeholder,
          allowEmpty: prompt.type === "text",
        },
      })
    })
  }

  function owned(userId: string, id: string): Flow {
    const flow = flows.get(id)
    if (!flow || flow.userId !== userId) throw new NotFoundError("Sign-in not found")
    return flow
  }

  function cancel(userId: string, id: string) {
    const flow = flows.get(id)
    if (!flow || flow.userId !== userId) return
    flow.controller.abort()
    flow.answer?.reject(new Error("Sign-in cancelled"))
    flows.delete(id)
  }

  return {
    start(userId: string, provider: string): LoginState {
      sweep()
      const models = modelsFor(userId)
      const oauth = models.getProvider(provider)?.auth.oauth
      if (!oauth) throw new InvalidRequestError("Subscription sign-in is not available for this provider")
      // One sign-in per provider at a time.
      for (const [id, flow] of flows)
        if (flow.userId === userId && flow.state.provider === provider) cancel(userId, id)

      const id = randomUUID()
      const controller = new AbortController()
      const flow: Flow = {
        userId,
        controller,
        expires: Date.now() + FLOW_TTL_MS,
        state: { id, provider, status: "starting", message: `Starting ${oauth.name} sign-in…` },
      }
      flows.set(id, flow)

      models
        .login(
          provider,
          "oauth",
          {
            signal: controller.signal,
            notify: (event) => announce(flow, event),
            prompt: (prompt) => ask(flow, prompt),
          },
          { getDeviceId },
        )
        .then(() => {
          if (!controller.signal.aborted)
            update(flow, { status: "connected", message: `${oauth.name} connected` })
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) update(flow, { status: "error", message: errorMessage(error) })
        })
        .finally(() => {
          // Keep the final state briefly so the client can read it, then forget the flow.
          flow.expires = Math.min(flow.expires, Date.now() + 60_000)
        })

      return flow.state
    },

    get: (userId: string, id: string): LoginState => owned(userId, id).state,

    answer(userId: string, id: string, value: string) {
      const flow = owned(userId, id)
      if (!flow.answer) throw new InvalidRequestError("This sign-in is not waiting for input")
      const answer = flow.answer
      flow.answer = undefined
      update(flow, {
        status: "waiting",
        url: flow.state.url,
        code: flow.state.code,
        message: "Finishing sign-in…",
      })
      answer.resolve(value.trim())
    },

    cancel,
  }
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes("invalid_grant")) return "That code was wrong or has expired. Try again."
  // Token exchange errors echo request URLs and response bodies; keep only the summary.
  return (
    message
      .split(/\n| url=/)[0]
      ?.trim()
      .slice(0, 200) || "Sign-in failed"
  )
}

export type LoginService = ReturnType<typeof createLoginService>
