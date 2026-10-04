/**
 * The shapes of data the server sends back.
 *
 * These are copied by hand from the server for now. Phase 3 moves every shape
 * that crosses the wire into a shared `packages/protocol`, so the two sides
 * can't drift apart.
 */

export interface ProviderInfo {
  id: string
  name: string
  /** What its API key is called. Null if it can't use an API key. */
  keyLabel: string | null
  /** Its subscription sign-in name. Null if it has none. */
  subscription: string | null
  modelCount: number
  featured: boolean
}

/** A credential the user saved. Only a hint like "…a1b2", never the secret. */
export interface SavedCredential {
  provider: string
  kind: "apiKey" | "oauth"
  hint: string
  createdAt: number
}

export interface ProvidersResponse {
  providers: ProviderInfo[]
  saved: SavedCredential[]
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

/** A subscription sign-in in progress (see core/models/logins.ts on the server). */
export interface LoginState {
  id: string
  provider: string
  status: "starting" | "waiting" | "prompt" | "connected" | "error"
  message: string
  url?: string
  code?: string
  prompt?: {
    message: string
    placeholder?: string
    allowEmpty: boolean
  }
}

/** An agent. Dates are milliseconds since 1970. */
export interface AgentInfo {
  id: string
  name: string
  job: string
  provider: string | null
  model: string | null
  status: "idle" | "thinking" | "working" | "waiting" | "blocked"
  createdAt: number
  updatedAt: number
}

export interface NewAgent {
  name: string
  job?: string
  provider?: string
  model?: string
}

export interface AgentChanges {
  name?: string
  job?: string
  provider?: string
  model?: string
}

export type AgentFileName = "SOUL.md" | "USER.md" | "MEMORY.md"
