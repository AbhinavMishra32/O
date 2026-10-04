/**
 * Edit the agent's instructions: its system prompt, in Markdown.
 *
 * The text box shows the saved instructions until you type. Then "Save" and
 * "Discard" appear; nothing reaches the server until you save.
 */
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Textarea,
} from "@opaline/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useClient } from "../../lib/context.tsx"
import type { AgentInfo } from "../../lib/types.ts"

export function InstructionsCard({ agent }: { agent: AgentInfo }) {
  const client = useClient()
  const queryClient = useQueryClient()

  // What's in the text box. null = not edited, so show the saved instructions.
  const [draft, setDraft] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (instructions: string) => client.updateAgent(agent.id, { instructions }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agents"] })
      setDraft(null)
    },
  })

  const text = draft ?? agent.instructions
  const hasChanges = draft !== null && draft !== agent.instructions

  return (
    <Card>
      <CardHeader>
        <CardTitle>Instructions</CardTitle>
        <CardDescription>
          Its system prompt: who it is, how it works, its rules. The agent reads this at the start of every
          conversation.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <Textarea
          aria-label="Instructions"
          value={text}
          onChange={(event) => setDraft(event.target.value)}
          rows={14}
          spellCheck={false}
          className="font-mono text-source-sm"
        />
        {save.error && (
          <Alert variant="destructive">
            <AlertDescription>{save.error.message}</AlertDescription>
          </Alert>
        )}
      </CardContent>

      <CardFooter className="justify-end">
        {hasChanges && (
          <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
            Discard changes
          </Button>
        )}
        <Button type="button" disabled={!hasChanges || save.isPending} onClick={() => save.mutate(text)}>
          {save.isPending ? "Saving…" : "Save instructions"}
        </Button>
      </CardFooter>
    </Card>
  )
}
