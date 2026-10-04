/**
 * Picks the model new agents start with.
 *
 * Only models the user can actually use are offered (from providers they've
 * connected). If their saved choice stops being usable, for example because
 * they removed that key, the first available model is shown instead.
 */
import { Card, CardDescription, CardHeader, CardRow, CardTitle } from "@opaline/ui"
import { ModelPicker, type ModelProvider, ProviderIcon } from "@opaline/ui/thread"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useClient } from "../../lib/context.tsx"
import { iconFor } from "../../lib/provider-icon.ts"
import type { ModelInfo, ProviderInfo, UserSettings } from "../../lib/types.ts"
import { useProviders } from "./use-providers.ts"

interface ModelChoice {
  provider: string
  model: string
}

export function DefaultModelCard() {
  const client = useClient()
  const queryClient = useQueryClient()
  const providers = useProviders()
  const models = useQuery({ queryKey: ["models"], queryFn: () => client.models() })
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => client.settings() })

  const saveDefault = useMutation({
    mutationFn: (choice: ModelChoice) => client.setDefaultModel(choice.provider, choice.model),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings"] }),
  })

  const groups = groupModelsByProvider(models.data ?? [], providers.data?.providers ?? [])
  const shownChoice = chooseShownModel(groups, settings.data)

  let emptyText = "Sign in or add a provider key to choose a model."
  if (models.isPending) {
    emptyText = "Loading models…"
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Default model</CardTitle>
        <CardDescription>New agents start with this model. You can change it per agent.</CardDescription>
      </CardHeader>
      <CardRow>
        {shownChoice ? (
          <ModelPicker
            providers={groups}
            value={shownChoice}
            onValueChange={(choice) => saveDefault.mutate(choice)}
          />
        ) : (
          <span className="text-ui text-muted-foreground">{emptyText}</span>
        )}
      </CardRow>
    </Card>
  )
}

/** The saved default if it's still available, otherwise the first available model. */
function chooseShownModel(groups: ModelProvider[], settings: UserSettings | undefined): ModelChoice | null {
  const savedProvider = settings?.defaultProvider
  const savedModel = settings?.defaultModel
  if (savedProvider && savedModel && isAvailable(groups, savedProvider, savedModel)) {
    return { provider: savedProvider, model: savedModel }
  }

  const firstGroup = groups[0]
  const firstModel = firstGroup?.models[0]
  if (!firstGroup || !firstModel) {
    return null
  }
  return { provider: firstGroup.id, model: firstModel.id }
}

function isAvailable(groups: ModelProvider[], providerId: string, modelId: string): boolean {
  const group = groups.find((g) => g.id === providerId)
  if (!group) {
    return false
  }
  return group.models.some((model) => model.id === modelId)
}

/** Turns a flat list of models into one group per provider, the shape ModelPicker wants. */
function groupModelsByProvider(models: ModelInfo[], providers: ProviderInfo[]): ModelProvider[] {
  const groups: ModelProvider[] = []

  for (const model of models) {
    let group = groups.find((g) => g.id === model.provider)
    if (!group) {
      const provider = providers.find((p) => p.id === model.provider)
      group = {
        id: model.provider,
        name: provider ? provider.name : model.provider,
        icon: iconComponentFor(model.provider),
        models: [],
      }
      groups.push(group)
    }

    group.models.push({ id: model.id, name: model.name, reasoning: model.reasoning })
  }

  return groups
}

/** ModelPicker draws each provider's icon itself, so it wants a component, not an element. */
function iconComponentFor(providerId: string) {
  const iconName = iconFor(providerId)

  function Icon({ className }: { className?: string }) {
    return <ProviderIcon provider={iconName} className={className} />
  }
  return Icon
}
