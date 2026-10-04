/**
 * Settings → Providers: which AI models this user can use.
 *
 *   DefaultModelCard    the model new agents start with
 *   SubscriptionsCard   sign in with ChatGPT, Claude or Copilot
 *   ApiKeysCard         paste an API key for any of ~40 providers
 */
import { ApiKeysCard } from "./ApiKeysCard.tsx"
import { DefaultModelCard } from "./DefaultModelCard.tsx"
import { SubscriptionsCard } from "./SubscriptionsCard.tsx"

export function ProvidersPage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
      <DefaultModelCard />
      <SubscriptionsCard />
      <ApiKeysCard />
    </div>
  )
}
