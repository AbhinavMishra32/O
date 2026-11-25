/**
 * Everything about AI models for a user: which providers exist, which ones the
 * user has connected, and which models they can use.
 *
 * Uses pi (`@earendil-works/pi-ai`), which knows every provider, how to call
 * it, and how to sign in to it. Each user gets their own pi `Models` object,
 * connected to their own credential store, so it only ever uses their keys.
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import type { AuthContext, MutableModels } from "@earendil-works/pi-ai"
import { builtinModels } from "@earendil-works/pi-ai/providers/all"
import { eq } from "drizzle-orm"
import { InvalidRequestError } from "../errors.ts"
import type { Cipher } from "../vault/cipher.ts"
import { UserCredentialStore } from "../vault/credential-store.ts"
import { buildProviderCatalog, type ProviderInfo } from "./catalog.ts"
import { openaiProviderWithChatGPTModels } from "./chatgpt-models.ts"
import { LiveCatalog } from "./live-catalog.ts"

/** A model the user can pick, e.g. Claude Sonnet from Anthropic. */
export interface ModelInfo {
  provider: string
  id: string
  name: string
  reasoning: boolean
  contextWindow: number
}

/** A credential the user has saved, as the app may see it: never the secret itself. */
export interface SavedCredential {
  provider: string
  kind: "apiKey" | "oauth"
  hint: string
  createdAt: Date
}

/**
 * By default pi also looks for keys in environment variables and config files
 * on the machine. On a shared server that would mean every user silently uses
 * the server's keys. This tells pi: there are no env vars and no files.
 */
const noMachineCredentials: AuthContext = {
  env: async () => undefined,
  fileExists: async () => false,
}

export class ModelsService {
  /** The current models of every provider, fetched while the server runs. */
  readonly live: LiveCatalog
  private db: DB
  private cipher: Cipher
  private catalog: ProviderInfo[] = buildProviderCatalog()

  /** Built on first use and kept, one per user. */
  private credentialStores = new Map<string, UserCredentialStore>()
  private piModels = new Map<string, MutableModels>()

  constructor(db: DB, cipher: Cipher, live = new LiveCatalog(db)) {
    this.db = db
    this.live = live
    this.cipher = cipher
  }

  /** pi's models object for this user, wired to this user's credentials only. */
  forUser(userId: string): MutableModels {
    let models = this.piModels.get(userId)
    if (!models) {
      models = builtinModels({
        credentials: this.credentialStoreFor(userId),
        authContext: noMachineCredentials,
      })
      // With a ChatGPT sign-in, only list the OpenAI models it can actually run.
      models.setProvider(openaiProviderWithChatGPTModels(this.live))
      for (const provider of models.getProviders()) {
        models.setProvider(this.live.overlay(provider))
      }
      this.piModels.set(userId, models)
    }
    return models
  }

  /** Every provider a user could connect. */
  providers(): ProviderInfo[] {
    return this.catalog
  }

  /** The credentials this user has saved: provider, kind and hint only. */
  async saved(userId: string): Promise<SavedCredential[]> {
    const table = schema.providerCredential
    return await this.db
      .select({
        provider: table.provider,
        kind: table.kind,
        hint: table.hint,
        createdAt: table.createdAt,
      })
      .from(table)
      .where(eq(table.userId, userId))
  }

  async saveApiKey(userId: string, providerId: string, key: string) {
    const provider = this.catalog.find((p) => p.id === providerId)
    if (!provider || provider.keyLabel === null) {
      throw new InvalidRequestError(`Unknown provider: ${providerId}`)
    }

    const trimmedKey = key.trim()
    if (trimmedKey === "") {
      throw new InvalidRequestError("API key is empty")
    }

    const store = this.credentialStoreFor(userId)
    await store.modify(providerId, async () => {
      return { type: "api_key", key: trimmedKey }
    })
  }

  /** Remove an API key, or sign out of a subscription. */
  async remove(userId: string, providerId: string) {
    await this.forUser(userId).logout(providerId)
  }

  /** Every model this user's saved credentials can actually run: provider by provider, the newest first. */
  async available(userId: string): Promise<ModelInfo[]> {
    const models = await this.forUser(userId).getAvailable()
    const byProvider = new Map<string, (typeof models)[number][]>()
    for (const model of models) {
      if (this.live.offers(model.provider, model.id)) {
        byProvider.set(model.provider, [...(byProvider.get(model.provider) ?? []), model])
      }
    }

    const result: ModelInfo[] = []
    for (const model of [...byProvider.values()].flatMap((list) =>
      list.sort((a, b) => this.live.compare(a, b)),
    )) {
      result.push({
        provider: model.provider,
        id: model.id,
        name: model.name,
        reasoning: model.reasoning,
        contextWindow: model.contextWindow,
      })
    }
    return result
  }

  private credentialStoreFor(userId: string): UserCredentialStore {
    let store = this.credentialStores.get(userId)
    if (!store) {
      store = new UserCredentialStore(this.db, this.cipher, userId)
      this.credentialStores.set(userId, store)
    }
    return store
  }
}
