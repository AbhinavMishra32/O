/**
 * The models this user can use, grouped by provider: the shape Opaline's
 * ModelPicker wants. Used by the Default model card and by agent forms.
 */
import { type ModelProvider, ProviderIcon } from "@app/ui/thread"
import { useQuery } from "@tanstack/react-query"
import { useClient } from "./context.tsx"
import { iconFor } from "./provider-icon.ts"
import type { ModelInfo, ProviderInfo } from "./types.ts"

/** A provider + model pair, e.g. { provider: "anthropic", model: "claude-sonnet-4-6" }. */
export interface ModelChoice {
  provider: string
  model: string
}

/** Fetches models and providers, and groups them. `groups` is empty while loading. */
export function useModelGroups() {
  const client = useClient()
  // The server keeps the list current; a page left open asks again now and then.
  const models = useQuery({
    queryKey: ["models"],
    queryFn: () => client.models(),
    refetchInterval: 10 * 60 * 1000,
  })
  const providers = useQuery({ queryKey: ["providers"], queryFn: () => client.providers() })

  const groups = groupModelsByProvider(models.data ?? [], providers.data?.providers ?? [])
  return { groups, isLoading: models.isPending }
}

export function isModelAvailable(groups: ModelProvider[], choice: ModelChoice): boolean {
  const group = groups.find((g) => g.id === choice.provider)
  if (!group) {
    return false
  }
  return group.models.some((model) => model.id === choice.model)
}

/** A model's display name ("Claude Sonnet 4.6"), or its id if it isn't in the list. */
export function modelName(groups: ModelProvider[], choice: ModelChoice): string {
  const group = groups.find((g) => g.id === choice.provider)
  const model = group?.models.find((m) => m.id === choice.model)
  if (!model) {
    return choice.model
  }
  return model.name
}

/** The first model in the list, or null if there are none. */
export function firstModel(groups: ModelProvider[]): ModelChoice | null {
  const firstGroup = groups[0]
  const model = firstGroup?.models[0]
  if (!firstGroup || !model) {
    return null
  }
  return { provider: firstGroup.id, model: model.id }
}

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
