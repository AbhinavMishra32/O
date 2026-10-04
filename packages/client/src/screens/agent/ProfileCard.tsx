/** Edit an agent's name, job and model. Nothing is saved until "Save". */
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
  Textarea,
} from "@opaline/ui"
import { ModelPicker } from "@opaline/ui/thread"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { firstModel, type ModelChoice, useModelGroups } from "../../lib/model-groups.tsx"
import type { AgentChanges, AgentInfo } from "../../lib/types.ts"

export function ProfileCard({ agent }: { agent: AgentInfo }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const { groups } = useModelGroups()

  const [name, setName] = useState(agent.name)
  const [job, setJob] = useState(agent.job)
  const [model, setModel] = useState<ModelChoice | null>(currentModel(agent))

  const save = useMutation({
    mutationFn: (changes: AgentChanges) => client.updateAgent(agent.id, changes),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["agents"] }),
  })

  const modelChanged = model?.provider !== agent.provider || model?.model !== agent.model
  const hasChanges = name !== agent.name || job !== agent.job || modelChanged

  // What the Model field shows: the picker, a button to choose one, or a note.
  let modelField = <FieldDescription>No models yet. Connect a provider first.</FieldDescription>
  if (groups.length > 0 && model) {
    modelField = <ModelPicker providers={groups} value={model} onValueChange={setModel} />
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

    const changes: AgentChanges = { name, job }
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
              <FieldDescription>
                Renaming doesn't change SOUL.md. Edit it below if you want it to match.
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="agent-job">What it does</FieldLabel>
              <Textarea
                id="agent-job"
                value={job}
                onChange={(event) => setJob(event.target.value)}
                maxLength={500}
                rows={3}
              />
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
