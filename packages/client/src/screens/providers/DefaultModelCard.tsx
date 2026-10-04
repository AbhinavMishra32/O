/**
 * Picks the model new agents start with.
 *
 * Only models the user can actually use are offered (from providers they've
 * connected). If their saved choice stops being usable, for example because
 * they removed that key, the first available model is shown instead.
 */
import { Card, CardDescription, CardHeader, CardRow, CardTitle } from "@opaline/ui"
import { ModelPicker, type ModelProvider } from "@opaline/ui/thread"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useClient } from "../../lib/context.tsx"
import { firstModel, isModelAvailable, type ModelChoice, useModelGroups } from "../../lib/model-groups.tsx"
import type { UserSettings } from "../../lib/types.ts"

export function DefaultModelCard() {
  const client = useClient()
  const queryClient = useQueryClient()
  const { groups, isLoading } = useModelGroups()
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => client.settings() })

  const saveDefault = useMutation({
    mutationFn: (choice: ModelChoice) => client.setDefaultModel(choice.provider, choice.model),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings"] }),
  })

  const shownChoice = chooseShownModel(groups, settings.data)

  let emptyText = "Sign in or add a provider key to choose a model."
  if (isLoading) {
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
  if (savedProvider && savedModel) {
    const saved = { provider: savedProvider, model: savedModel }
    if (isModelAvailable(groups, saved)) {
      return saved
    }
  }
  return firstModel(groups)
}
