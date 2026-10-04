/**
 * Creates an agent: a name, what it's for, and the model it thinks with.
 * The model starts as your default model (or the first one you can use).
 */
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Textarea,
} from "@opaline/ui"
import { ModelPicker } from "@opaline/ui/thread"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { firstModel, isModelAvailable, type ModelChoice, useModelGroups } from "../../lib/model-groups.tsx"
import type { NewAgent } from "../../lib/types.ts"

export function NewAgentDialog({ onClose }: { onClose: () => void }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const { groups } = useModelGroups()
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => client.settings() })

  // null until the user picks a model; until then we show the default.
  const [pickedModel, setPickedModel] = useState<ModelChoice | null>(null)

  let defaultModel = firstModel(groups)
  const savedDefault = settings.data
  if (savedDefault?.defaultProvider && savedDefault.defaultModel) {
    const saved = { provider: savedDefault.defaultProvider, model: savedDefault.defaultModel }
    if (isModelAvailable(groups, saved)) {
      defaultModel = saved
    }
  }
  const shownModel = pickedModel ?? defaultModel

  const create = useMutation({
    mutationFn: (input: NewAgent) => client.createAgent(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agents"] })
      onClose()
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)

    const input: NewAgent = {
      name: String(form.get("name") ?? ""),
      job: String(form.get("job") ?? ""),
    }
    if (shownModel) {
      input.provider = shownModel.provider
      input.model = shownModel.model
    }
    create.mutate(input)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>New agent</DialogTitle>
            <DialogDescription>You can change all of this later.</DialogDescription>
          </DialogHeader>

          <FieldGroup className="py-4">
            <Field>
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input id="name" name="name" placeholder="Researcher" maxLength={40} autoFocus required />
            </Field>

            <Field>
              <FieldLabel htmlFor="job">What it does</FieldLabel>
              <Textarea
                id="job"
                name="job"
                placeholder="Finds papers on a topic and summarises what they found."
                maxLength={500}
                rows={3}
              />
              <FieldDescription>Written into its SOUL.md as its job.</FieldDescription>
            </Field>

            <Field>
              <FieldLabel>Model</FieldLabel>
              {shownModel ? (
                <ModelPicker providers={groups} value={shownModel} onValueChange={setPickedModel} />
              ) : (
                <FieldDescription>
                  No models yet. Connect a provider, then pick one on the agent's page.
                </FieldDescription>
              )}
            </Field>

            {create.error && (
              <Alert variant="destructive">
                <AlertDescription>{create.error.message}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Create agent"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
