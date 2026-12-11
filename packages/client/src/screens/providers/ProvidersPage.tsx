/**
 * Settings: which AI models you can use, and your account.
 *
 *   DefaultModelCard    the model new agents start with
 *   SubscriptionsCard   sign in with ChatGPT, Claude or Copilot
 *   ApiKeysCard         paste an API key for any of ~40 providers
 *   AccountCard         who you are, and Sign out
 */
import { Page } from "../../components/Page.tsx"
import { AccountCard } from "./AccountCard.tsx"
import { ApiKeysCard } from "./ApiKeysCard.tsx"
import { DefaultModelCard } from "./DefaultModelCard.tsx"
import { SubscriptionsCard } from "./SubscriptionsCard.tsx"

export function ProvidersPage() {
  return (
    <Page title="Settings">
      <DefaultModelCard />
      <SubscriptionsCard />
      <ApiKeysCard />
      <AccountCard />
    </Page>
  )
}
