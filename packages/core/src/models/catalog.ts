/**
 * The list of AI providers a user can connect, built once from pi's built-in
 * providers (Anthropic, OpenAI, Google, …).
 *
 * Popular providers come first, in a fixed order. The rest follow alphabetically.
 */
import { builtinProviders } from "@earendil-works/pi-ai/providers/all"

/** A provider as the app sees it. */
export interface ProviderInfo {
  id: string
  name: string
  /** What its API key is called, e.g. "Anthropic API key". Null if it has no API-key sign-in. */
  keyLabel: string | null
  /** Its subscription sign-in, e.g. "Anthropic (Claude Pro/Max)". Null if it has none. */
  subscription: string | null
  modelCount: number
  featured: boolean
}

const FEATURED_PROVIDERS = [
  "anthropic",
  "openai",
  "google",
  "xai",
  "openrouter",
  "meta",
  "mistral",
  "deepseek",
  "groq",
]

export function buildProviderCatalog(): ProviderInfo[] {
  const catalog: ProviderInfo[] = []

  for (const provider of builtinProviders()) {
    const apiKey = provider.auth.apiKey
    const subscription = provider.auth.oauth

    // Some providers only read keys from the machine's environment. Users can't
    // connect those from the app, so they're left out.
    const canAddApiKey = apiKey !== undefined && apiKey.login !== undefined
    const canSignIn = subscription !== undefined
    if (!canAddApiKey && !canSignIn) {
      continue
    }

    catalog.push({
      id: provider.id,
      name: provider.name,
      keyLabel: canAddApiKey ? apiKey.name : null,
      subscription: canSignIn ? subscription.name : null,
      modelCount: provider.getModels().length,
      featured: FEATURED_PROVIDERS.includes(provider.id),
    })
  }

  catalog.sort(compareProviders)
  return catalog
}

/** Featured providers first (in FEATURED_PROVIDERS order), then the rest A to Z. */
function compareProviders(a: ProviderInfo, b: ProviderInfo): number {
  const rankA = featuredRank(a.id)
  const rankB = featuredRank(b.id)
  if (rankA !== rankB) {
    return rankA - rankB
  }
  return a.name.localeCompare(b.name)
}

/** 0, 1, 2… for featured providers; one past the last for everyone else. */
function featuredRank(providerId: string): number {
  const position = FEATURED_PROVIDERS.indexOf(providerId)
  if (position === -1) {
    return FEATURED_PROVIDERS.length
  }
  return position
}
