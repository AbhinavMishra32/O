/**
 * The list of providers you can connect with an API key.
 * Popular ones are shown first; "Show all" reveals the rest.
 */
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardRow,
  CardTitle,
  Skeleton,
} from "@opaline/ui"
import { ProviderIcon } from "@opaline/ui/thread"
import { useState } from "react"
import { iconFor } from "../../lib/provider-icon.ts"
import type { ProviderInfo } from "../../lib/types.ts"
import { ApiKeyDialog } from "./ApiKeyDialog.tsx"
import { findSavedCredential, useProviders } from "./use-providers.ts"

export function ApiKeysCard() {
  const providers = useProviders()
  const [showAll, setShowAll] = useState(false)
  const [editing, setEditing] = useState<ProviderInfo | null>(null)

  const saved = providers.data?.saved
  const allWithKeys = (providers.data?.providers ?? []).filter((provider) => provider.keyLabel !== null)

  // By default, show featured providers plus any the user has already connected.
  let visible = allWithKeys
  if (!showAll) {
    visible = allWithKeys.filter((provider) => {
      return provider.featured || findSavedCredential(saved, provider.id) !== undefined
    })
  }
  const hasHiddenProviders = visible.length < allWithKeys.length

  return (
    <Card>
      <CardHeader>
        <CardTitle>API keys</CardTitle>
        <CardDescription>Keys are encrypted on the server. Agents never see them.</CardDescription>
      </CardHeader>

      {providers.isPending && <LoadingRows />}

      {providers.error && (
        <div className="px-4 pb-4">
          <Alert variant="destructive">
            <AlertDescription>{providers.error.message}</AlertDescription>
          </Alert>
        </div>
      )}

      <div>
        {visible.map((provider) => {
          const credential = findSavedCredential(saved, provider.id)
          return (
            <CardRow key={provider.id}>
              <div className="flex min-w-0 items-center gap-3">
                <ProviderIcon provider={iconFor(provider.id)} className="size-4 shrink-0" />
                <span className="truncate">{provider.name}</span>
                {credential && <Badge>{credential.hint}</Badge>}
              </div>
              <Button
                variant={credential ? "ghost" : "outline"}
                size="sm"
                onClick={() => setEditing(provider)}
              >
                {credential ? "Change" : "Add key"}
              </Button>
            </CardRow>
          )
        })}
      </div>

      {(hasHiddenProviders || showAll) && (
        <div className="px-2 py-2">
          <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
            {showAll ? "Show fewer" : `Show all ${allWithKeys.length} providers`}
          </Button>
        </div>
      )}

      {editing && (
        <ApiKeyDialog
          provider={editing}
          hasKey={findSavedCredential(saved, editing.id) !== undefined}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  )
}

function LoadingRows() {
  return (
    <div className="flex flex-col gap-2 px-4 pb-4">
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
    </div>
  )
}
