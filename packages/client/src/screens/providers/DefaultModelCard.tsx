/**
 * Picks the model new agents start with.
 *
 * Only models the user can actually use are offered (from providers they've
 * connected). If their saved choice stops being usable, for example because
 * they removed that key, the first available model is shown instead.
 */
import { CardRow } from "@app/ui"
import { ModelPicker, type ModelProvider } from "@app/ui/thread"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { RowText, Section } from "../../components/Section.tsx"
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
    <Section title="Models">
      <CardRow className="py-4 max-sm:flex-col max-sm:items-start">
        <RowText title="Default model">
          New agents start with this model. You can change it per agent.
        </RowText>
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
    </Section>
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
