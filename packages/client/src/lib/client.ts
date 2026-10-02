import { createAuthClient } from "better-auth/react"
import type { ClientConfig } from "../config.tsx"

/** Typed shapes returned by the server. Kept here until they move to @app/protocol. */
export interface ProviderInfo {
  id: string
  name: string
  keyLabel: string | null
  subscription: string | null
  modelCount: number
  featured: boolean
}
export interface SavedCredential {
  provider: string
  kind: "apiKey" | "oauth"
  hint: string
  createdAt: number
}
export interface ModelInfo {
  provider: string
  id: string
  name: string
  reasoning: boolean
  contextWindow: number
}
export interface UserSettings {
  defaultProvider: string | null
  defaultModel: string | null
}

/** A subscription sign-in running on the server. */
export interface LoginState {
  id: string
  provider: string
  status: "starting" | "waiting" | "prompt" | "connected" | "error" | "cancelled"
  message: string
  url?: string
  code?: string
  prompt?: { message: string; placeholder?: string; allowEmpty: boolean }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** One place that knows how to talk to the server: auth client + JSON API. */
export function createClient(config: ClientConfig) {
  const origin = config.serverUrl || window.location.origin
  const { tokens } = config

  const auth = createAuthClient({
    baseURL: origin,
    fetchOptions: {
      auth: { type: "Bearer", token: () => tokens.get() ?? "" },
      onSuccess: (ctx) => {
        const token = ctx.response.headers.get("set-auth-token")
        if (token) tokens.set(token)
      },
    },
  })

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = tokens.get()
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      throw new ApiError(data?.error ?? `Request failed (${res.status})`, res.status)
    }
    return (res.status === 204 ? undefined : await res.json()) as T
  }

  return {
    auth,
    async signOut() {
      await auth.signOut().catch(() => {})
      tokens.clear()
    },
    setup: () => request<{ hasOwner: boolean }>("GET", "/api/setup"),
    providers: () =>
      request<{ providers: ProviderInfo[]; saved: SavedCredential[] }>("GET", "/api/providers"),
    saveKey: (provider: string, key: string) =>
      request<void>("PUT", `/api/providers/${encodeURIComponent(provider)}/key`, { key }),
    removeKey: (provider: string) =>
      request<void>("DELETE", `/api/providers/${encodeURIComponent(provider)}/key`),
    startLogin: (provider: string) => request<LoginState>("POST", "/api/logins", { provider }),
    login: (id: string) => request<LoginState>("GET", `/api/logins/${encodeURIComponent(id)}`),
    answerLogin: (id: string, value: string) =>
      request<void>("POST", `/api/logins/${encodeURIComponent(id)}/answer`, { value }),
    cancelLogin: (id: string) => request<void>("DELETE", `/api/logins/${encodeURIComponent(id)}`),
    models: () => request<{ models: ModelInfo[] }>("GET", "/api/models"),
    settings: () => request<UserSettings>("GET", "/api/settings"),
    setDefaultModel: (provider: string, model: string) =>
      request<void>("PUT", "/api/settings/default-model", { provider, model }),
  }
}

export type Client = ReturnType<typeof createClient>
