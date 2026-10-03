import type { DB } from "@app/db"
import { schema } from "@app/db"
import type { AuthContext, MutableModels } from "@earendil-works/pi-ai"
import { builtinModels, builtinProviders } from "@earendil-works/pi-ai/providers/all"
import { eq } from "drizzle-orm"
import { InvalidRequestError } from "../errors.ts"
import { createCredentialStore } from "../vault/credential-store.ts"
import type { Cipher } from "../vault/crypto.ts"

/** Users only get the credentials they saved, never the server's env vars or files. */
const isolatedAuth: AuthContext = {
  env: async () => undefined,
  fileExists: async () => false,
}

/** Shown first in pickers. Everything else follows alphabetically. */
const FEATURED = ["anthropic", "openai", "google", "xai", "openrouter", "meta", "mistral", "deepseek", "groq"]

export interface ProviderInfo {
  id: string
  name: string
  keyLabel: string | null
  subscription: string | null
  modelCount: number
  featured: boolean
}

export interface ModelInfo {
  provider: string
  id: string
  name: string
  reasoning: boolean
  contextWindow: number
}

export interface SavedCredential {
  provider: string
  kind: "apiKey" | "oauth"
  hint: string
  createdAt: Date
}

export function createModelsService(db: DB, cipher: Cipher) {
  const t = schema.providerCredential
  const perUser = new Map<string, MutableModels>()

  /** A pi-ai `Models` collection that resolves auth from this user's vault. */
  function forUser(userId: string): MutableModels {
    let models = perUser.get(userId)
    if (!models) {
      models = builtinModels({
        credentials: createCredentialStore(db, cipher, userId),
        authContext: isolatedAuth,
      })
      perUser.set(userId, models)
    }
    return models
  }

  const catalog: ProviderInfo[] = builtinProviders()
    .filter((p) => p.auth.apiKey?.login || p.auth.oauth)
    .map((p) => ({
      id: p.id,
      name: p.name,
      keyLabel: p.auth.apiKey?.login ? p.auth.apiKey.name : null,
      subscription: p.auth.oauth?.name ?? null,
      modelCount: p.getModels().length,
      featured: FEATURED.includes(p.id),
    }))
    .sort((a, b) => {
      const fa = FEATURED.indexOf(a.id)
      const fb = FEATURED.indexOf(b.id)
      if (fa !== -1 || fb !== -1) return (fa === -1 ? 99 : fa) - (fb === -1 ? 99 : fb)
      return a.name.localeCompare(b.name)
    })

  return {
    forUser,

    providers: (): ProviderInfo[] => catalog,

    saved(userId: string): SavedCredential[] {
      return db
        .select({ provider: t.provider, kind: t.kind, hint: t.hint, createdAt: t.createdAt })
        .from(t)
        .where(eq(t.userId, userId))
        .all()
    },

    async saveApiKey(userId: string, provider: string, key: string) {
      if (!catalog.some((p) => p.id === provider && p.keyLabel))
        throw new InvalidRequestError(`Unknown provider: ${provider}`)
      const trimmed = key.trim()
      if (!trimmed) throw new InvalidRequestError("API key is empty")
      await createCredentialStore(db, cipher, userId).modify(provider, async () => ({
        type: "api_key",
        key: trimmed,
      }))
    },

    async remove(userId: string, provider: string) {
      await forUser(userId).logout(provider)
    },

    /** Chat models from providers this user has credentials for. */
    async available(userId: string): Promise<ModelInfo[]> {
      const models = await forUser(userId).getAvailable()
      return models.map((m) => ({
        provider: m.provider,
        id: m.id,
        name: m.name,
        reasoning: m.reasoning,
        contextWindow: m.contextWindow,
      }))
    },
  }
}

export type ModelsService = ReturnType<typeof createModelsService>
