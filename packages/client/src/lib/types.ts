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

/** An agent's definition. Dates are milliseconds since 1970. */
export interface AgentInfo {
  id: string
  name: string
  description: string
  instructions: string
  provider: string | null
  model: string | null
  createdAt: number
  updatedAt: number
}

export interface NewAgent {
  name: string
  description?: string
  instructions?: string
  provider?: string
  model?: string
}

export interface AgentChanges {
  name?: string
  description?: string
  instructions?: string
  provider?: string
  model?: string
}

/**
 * Where a memory document is: its path, and for an agent's own document
 * (/memories/agent/…), whose.
 */
export interface MemoryPlace {
  path: string
  agentId?: string
}

/** A memory document in the list (no content). */
export interface MemoryDocumentInfo {
  path: string
  /** Null: shared by all your agents. */
  agentId: string | null
  /** Whose own document it is. Null when shared. */
  agentName: string | null
  version: number
  bytes: number
  updatedAt: number
  deleted: boolean
}

export interface MemoryDocument {
  path: string
  agentId: string | null
  content: string
  version: number
  updatedAt: number
}

/** create, edit, delete, rename, restore or redact. */
export type MemoryOperation = "create" | "edit" | "delete" | "rename" | "restore" | "redact"

/** One change to a document. */
export interface MemoryChange {
  version: number
  operation: MemoryOperation
  path: string
  /** The agent that made it. Null: you did. */
  agentId: string | null
  /** Null when it was you, or the agent has been deleted. */
  agentName: string | null
  /** The chat it happened in, while that chat exists. */
  chatId: string | null
  reason: string
  added: number
  removed: number
  createdAt: number
}

/** A version's text and the one before it. */
export interface MemoryVersionText {
  version: number
  before: string
  after: string
}
