/**
 * Sign in with a subscription you already pay for: ChatGPT, Claude or GitHub Copilot.
 * Each one signs in to the pi provider that serves its models.
 */
import { Badge, Button, Card, CardDescription, CardHeader, CardRow, CardTitle } from "@opaline/ui"
import { ProviderIcon } from "@opaline/ui/thread"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { iconFor } from "../../lib/provider-icon.ts"
import type { SavedCredential } from "../../lib/types.ts"
import { SignInDialog } from "./SignInDialog.tsx"
import { findSavedCredential, useProviders } from "./use-providers.ts"

export interface Subscription {
  /** The pi provider the subscription signs in to. */
  provider: string
  name: string
  plan: string
}

const SUBSCRIPTIONS: Subscription[] = [
  { provider: "openai", name: "ChatGPT", plan: "ChatGPT Plus or Pro" },
  { provider: "anthropic", name: "Claude", plan: "Claude Pro or Max" },
  { provider: "github-copilot", name: "GitHub Copilot", plan: "GitHub Copilot" },
]

export function SubscriptionsCard() {
  const providers = useProviders()
  const [signingInTo, setSigningInTo] = useState<Subscription | null>(null)
  const saved = providers.data?.saved

  return (
    <Card>
      <CardHeader>
        <CardTitle>Subscriptions</CardTitle>
        <CardDescription>Sign in with a plan you already pay for instead of an API key.</CardDescription>
      </CardHeader>

      <div>
        {SUBSCRIPTIONS.map((subscription) => (
          <SubscriptionRow
            key={subscription.provider}
            subscription={subscription}
            credential={findSavedCredential(saved, subscription.provider)}
            onSignIn={() => setSigningInTo(subscription)}
          />
        ))}
      </div>

      {signingInTo && (
        <SignInDialog
          subscription={signingInTo}
          replacesApiKey={findSavedCredential(saved, signingInTo.provider)?.kind === "apiKey"}
          onClose={() => setSigningInTo(null)}
        />
      )}
    </Card>
  )
}

function SubscriptionRow({
  subscription,
  credential,
  onSignIn,
}: {
  subscription: Subscription
  credential: SavedCredential | undefined
  onSignIn: () => void
}) {
  const client = useClient()
  const queryClient = useQueryClient()
  const isSignedIn = credential?.kind === "oauth"

  const signOut = useMutation({
    mutationFn: () => client.removeKey(subscription.provider),
    onSuccess: () => queryClient.invalidateQueries(),
  })

  return (
    <CardRow>
      <div className="flex min-w-0 items-center gap-3">
        <ProviderIcon provider={iconFor(subscription.provider)} className="size-4 shrink-0" />
        <span className="truncate">{subscription.name}</span>
        {isSignedIn && <Badge>signed in</Badge>}
      </div>

      {isSignedIn ? (
        <Button variant="ghost" size="sm" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          Sign out
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={onSignIn}>
          Sign in
        </Button>
      )}
    </CardRow>
  )
}
