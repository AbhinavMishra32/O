/** Deletes the agent and its files, after asking to be sure. */
import {
  Alert,
  AlertDescription,
  Button,
  CardRow,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@app/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { RowText, Section } from "../../components/Section.tsx"
import { useClient } from "../../lib/context.tsx"
import type { AgentInfo } from "../../lib/types.ts"

export function DeleteAgentCard({ agent }: { agent: AgentInfo }) {
  const [isConfirming, setIsConfirming] = useState(false)

  return (
    <Section title="Delete">
      <CardRow className="py-4 max-sm:flex-col max-sm:items-start">
        <RowText title="Delete agent">
          Deletes {agent.name} and its own memory documents. Memory shared with your other agents stays. This
          can't be undone.
        </RowText>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          onClick={() => setIsConfirming(true)}
        >
          Delete {agent.name}
        </Button>
      </CardRow>

      {isConfirming && <ConfirmDeleteDialog agent={agent} onClose={() => setIsConfirming(false)} />}
    </Section>
  )
}

function ConfirmDeleteDialog({ agent, onClose }: { agent: AgentInfo; onClose: () => void }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const remove = useMutation({
    mutationFn: () => client.deleteAgent(agent.id),
    onSuccess: async () => {
      // Leave the page first, so it doesn't try to reload an agent that's gone.
      await navigate({ to: "/" })
      queryClient.removeQueries({ queryKey: ["agents", agent.id] })
      await queryClient.invalidateQueries({ queryKey: ["agents"] })
    },
  })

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
        <DialogHeader>
          <DialogTitle>Delete {agent.name}?</DialogTitle>
          <DialogDescription>
            Its own memory documents are deleted too; shared memory stays.
          </DialogDescription>
        </DialogHeader>

        {remove.error && (
          <Alert variant="destructive">
            <AlertDescription>{remove.error.message}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
