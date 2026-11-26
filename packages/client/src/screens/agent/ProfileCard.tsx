/** Edit an agent's name, description and model. Nothing is saved until "Save". */
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
} from "@app/ui"
import { ModelPicker } from "@app/ui/thread"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { firstModel, isModelAvailable, type ModelChoice, useModelGroups } from "../../lib/model-groups.tsx"
import type { AgentChanges, AgentInfo } from "../../lib/types.ts"

export function ProfileCard({ agent }: { agent: AgentInfo }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const { groups } = useModelGroups()

  const [name, setName] = useState(agent.name)
  const [description, setDescription] = useState(agent.description)
  const [model, setModel] = useState<ModelChoice | null>(currentModel(agent))

  const save = useMutation({
    mutationFn: (changes: AgentChanges) => client.updateAgent(agent.id, changes),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["agents"] }),
  })

  // No model is null on both sides, so compare like with like.
  const pickedProvider = model ? model.provider : null
  const pickedModel = model ? model.model : null
  const modelChanged = pickedProvider !== agent.provider || pickedModel !== agent.model
  const hasChanges = name !== agent.name || description !== agent.description || modelChanged

  // What the Model field shows: the picker, a button to choose one, or a note.
  let modelField = <FieldDescription>No models yet. Connect a provider first.</FieldDescription>
  if (groups.length > 0 && model) {
    modelField = (
      <>
        <ModelPicker providers={groups} value={model} onValueChange={setModel} />
        {!isModelAvailable(groups, model) && (
          <FieldDescription>This model isn't available any more. Pick another one.</FieldDescription>
        )}
      </>
    )
  } else if (groups.length > 0) {
    modelField = (
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => setModel(firstModel(groups))}
      >
        Choose a model
      </Button>
    )
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const changes: AgentChanges = { name, description }
    if (modelChanged && model) {
      changes.provider = model.provider
      changes.model = model.model
    }
    save.mutate(changes)
  }

  return (
    <Card>
      <form onSubmit={submit}>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>

        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="agent-name">Name</FieldLabel>
              <Input
                id="agent-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={40}
                required
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="agent-description">Description</FieldLabel>
              <Input
                id="agent-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={300}
              />
              <FieldDescription>One line on what it's for. Other agents read this.</FieldDescription>
            </Field>

            <Field>
              <FieldLabel>Model</FieldLabel>
              {modelField}
            </Field>

            {save.error && (
              <Alert variant="destructive">
                <AlertDescription>{save.error.message}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </CardContent>

        <CardFooter className="justify-end">
          <Button type="submit" disabled={!hasChanges || save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

function currentModel(agent: AgentInfo): ModelChoice | null {
  if (!agent.provider || !agent.model) {
    return null
  }
  return { provider: agent.provider, model: agent.model }
}
