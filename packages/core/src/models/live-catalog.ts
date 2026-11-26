/**
 * The newest models, without waiting for an update of O.
 *
 * pi ships a list of every provider's models, but it's as old as the installed
 * pi. This keeps a current one beside it, for the whole server:
 *
 *   pi.dev      each provider's models, the same lists pi's own app uses
 *   models.dev  when each model came out, so the newest can be shown first
 *
 *   restore()        what was fetched last time, from the database: at startup
 *   keepFresh()      fetches when the lists are older than 4 hours, and goes on checking
 *   overlay(p)       a pi provider that also knows the live models
 *   offers(p, id)    is the model on the provider's current list?
 *   compare(a, b)    newest first
 *
 * Nothing here has to work: offline, O uses the last lists it fetched, then pi's own.
 * Nobody's keys or names are sent, only pi's version: pi.dev answers with the
 * list that version can run, so pi itself still needs updating now and then.
 *
 * Uses:    @app/db (model_catalog), pi's provider lists
 * Used by: models/service.ts, models/chatgpt-models.ts, models/catalog.ts
 * Built:   3.8
 */
import { type DB, schema } from "@app/db"
import { type Api, formatUserAgent, isModelType, type Model, type Provider } from "@earendil-works/pi-ai"
import { builtinProviders, getBuiltinModelDataGeneratedAt } from "@earendil-works/pi-ai/providers/all"

const PROVIDER_LIST_URL = "https://pi.dev/api/models/providers"
const RELEASE_DATES_URL = "https://models.dev/api.json"

const FRESH_FOR_MS = 4 * 60 * 60 * 1000
/** Checked often, fetched rarely: a laptop that slept for a day catches up soon after waking. */
const CHECK_EVERY_MS = 10 * 60 * 1000
const PROVIDER_TIMEOUT_MS = 10_000
/** A few megabytes. */
const RELEASE_DATES_TIMEOUT_MS = 60_000

const RELEASE_DATES = "release-dates"

interface ProviderList {
  models: Model<Api>[]
  etag: string | null
}

interface ReleaseDates {
  /** "openai/gpt-6.3-astra", and "gpt-6.3-astra" for any other provider → "2026-12-11" */
  dates: Record<string, string>
  etag: string | null
}

export class LiveCatalog {
  private db: DB
  private fetch: typeof fetch
  private lists = new Map<string, ProviderList>()
  private released: ReleaseDates = { dates: {}, etag: null }
  private checkedAt = 0
  private refreshing: Promise<void> | null = null

  constructor(db: DB, fetcher: typeof fetch = fetch) {
    this.db = db
    this.fetch = fetcher
  }

  async restore(): Promise<void> {
    for (const row of await this.db.select().from(schema.modelCatalog)) {
      if (row.id === RELEASE_DATES) {
        this.released = row.value as ReleaseDates
      } else {
        this.lists.set(row.id, row.value as ProviderList)
      }
    }
  }

  /** Runs in the background until the returned function is called. */
  keepFresh(): () => void {
    const check = () => {
      if (Date.now() - this.checkedAt > FRESH_FOR_MS) {
        void this.refresh()
      }
    }
    check()
    const timer = setInterval(check, CHECK_EVERY_MS)
    timer.unref()
    return () => clearInterval(timer)
  }

  /** Fetches every list now. Never throws: a list that can't be fetched stays as it was. */
  refresh(): Promise<void> {
    this.refreshing ??= this.fetchAll().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  overlay(provider: Provider): Provider {
    return {
      ...provider,
      getModels: () => {
        // A model that left the live list stays usable while pi knows it: an agent may still have it.
        const models = new Map<string, Model<Api>>()
        for (const model of [...provider.getModels(), ...this.liveModels(provider.id)]) {
          models.set(model.id, model)
        }
        return [...models.values()]
      },
    }
  }

  /** True for every model while there's no live list for its provider. */
  offers(providerId: string, modelId: string): boolean {
    const live = this.liveModels(providerId)
    return live.length === 0 || live.some((model) => model.id === modelId)
  }

  /** Newest first; on the same day, the higher version, then the shorter name (GPT-6 before GPT-6 Healthcare). */
  compare(a: Model<Api>, b: Model<Api>): number {
    return (
      this.releasedAt(b).localeCompare(this.releasedAt(a)) ||
      compareVersions(versionOf(b.name), versionOf(a.name)) ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name)
    )
  }

  /**
   * Chat models only. pi.dev also sends classifiers, whatever we ask for, and one can have the
   * same id as a chat model (gpt-6-luna is both). Checked here so lists saved earlier are covered.
   */
  private liveModels(providerId: string): Model<Api>[] {
    const models = this.lists.get(providerId)?.models ?? []
    return models.filter((model) => isModelType(model, "chat"))
  }

  /** "" when nobody knows: those go last. */
  private releasedAt(model: Model<Api>): string {
    return this.released.dates[`${model.provider}/${model.id}`] ?? this.released.dates[model.id] ?? ""
  }

  private async fetchAll(): Promise<void> {
    const providerIds = builtinProviders().map((provider) => provider.id)
    const results = await Promise.allSettled([
      this.fetchReleaseDates(),
      ...providerIds.map((id) => this.fetchProvider(id)),
    ])

    const failed = results.filter((result) => result.status === "rejected")
    if (failed.length < results.length) {
      this.checkedAt = Date.now()
    }
    if (failed.length > 0) {
      console.warn(
        `Models: ${failed.length} of ${results.length} lists couldn't be fetched`,
        failed[0]?.reason,
      )
    }
  }

  private async fetchProvider(id: string): Promise<void> {
    const known = this.lists.get(id)
    const url = `${PROVIDER_LIST_URL}/${encodeURIComponent(id)}?types=chat`
    const response = await this.get(url, known?.etag, PROVIDER_TIMEOUT_MS)
    if (response === null) {
      return
    }

    // Right after a pi update, the list that came with it can be the newer one.
    const publishedAt = Date.parse(response.headers.get("last-modified") ?? "")
    const shippedAt = getBuiltinModelDataGeneratedAt() ?? 0
    const models = publishedAt > shippedAt ? readModels(id, await response.json()) : []

    const list: ProviderList = { models, etag: response.headers.get("etag") }
    await this.save(id, list)
    this.lists.set(id, list)
  }

  private async fetchReleaseDates(): Promise<void> {
    const response = await this.get(RELEASE_DATES_URL, this.released.etag, RELEASE_DATES_TIMEOUT_MS)
    if (response === null) {
      return
    }
    const released = { dates: readReleaseDates(await response.json()), etag: response.headers.get("etag") }
    await this.save(RELEASE_DATES, released)
    this.released = released
  }

  /** Null: nothing new since `etag`, or no such list. */
  private async get(
    url: string,
    etag: string | null | undefined,
    timeoutMs: number,
  ): Promise<Response | null> {
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": formatUserAgent() }
    if (etag) {
      headers["If-None-Match"] = etag
    }
    const response = await this.fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
    if (response.status === 304 || response.status === 404) {
      return null
    }
    if (!response.ok) {
      throw new Error(`${url} answered ${response.status}`)
    }
    return response
  }

  private async save(id: string, value: ProviderList | ReleaseDates): Promise<void> {
    const table = schema.modelCatalog
    await this.db.insert(table).values({ id, value }).onConflictDoUpdate({ target: table.id, set: { value } })
  }
}

function readModels(providerId: string, body: unknown): Model<Api>[] {
  if (!Array.isArray(body)) {
    throw new Error(`The model list of ${providerId} isn't a list`)
  }
  const models: Model<Api>[] = []
  for (const entry of body) {
    // Only what can be shown and called.
    if (typeof entry?.id === "string" && typeof entry.name === "string" && typeof entry.api === "string") {
      models.push({ ...entry, provider: providerId })
    }
  }
  return models
}

/** models.dev's { openai: { models: { "gpt-6": { release_date } } } } → { "openai/gpt-6": "2026-09-22" } */
function readReleaseDates(body: unknown): Record<string, string> {
  const dates: Record<string, string> = {}
  const providers = body as Record<string, { models?: Record<string, { release_date?: unknown }> }>
  for (const [providerId, provider] of Object.entries(providers)) {
    for (const [modelId, model] of Object.entries(provider.models ?? {})) {
      if (typeof model.release_date === "string") {
        dates[`${providerId}/${modelId}`] = model.release_date
        // The same model elsewhere (Azure, a gateway), when that provider isn't listed: its first day out.
        const first = dates[modelId]
        if (first === undefined || model.release_date < first) {
          dates[modelId] = model.release_date
        }
      }
    }
  }
  return dates
}

/** "GPT-6.3 Astra" → [6, 3] */
function versionOf(name: string): number[] {
  const version = name.match(/\d+(\.\d+)*/)?.[0] ?? ""
  return version.split(".").map(Number)
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0)
    if (difference !== 0) {
      return difference
    }
  }
  return 0
}
