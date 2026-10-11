/**
 * A new memory document, written by you: shared with all your agents, or
 * one agent's own.
 *
 *   Shared, "PEOPLE/Sam.md"          → /memories/PEOPLE/Sam.md
 *   Researcher's own, "notes.md"     → /memories/agent/notes.md, for the Researcher
 *
 * Uses:    lib/client.ts, screens/home/use-agents.ts
 * Used by: screens/memory/MemoryPage.tsx
 * Built:   4.5
 */
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@opaline/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import type { MemoryPlace } from "../../lib/types.ts"
import { useAgents } from "../home/use-agents.ts"

const SHARED = "shared"

export function NewDocumentDialog({
  onCreated,
  onClose,
}: {
  onCreated: (place: MemoryPlace) => void
  onClose: () => void
}) {
  const client = useClient()
  const queryClient = useQueryClient()
  const agents = useAgents()
  const [whose, setWhose] = useState(SHARED)
  const [name, setName] = useState("")
  const [content, setContent] = useState("")

  function placeFor(): MemoryPlace {
    const cleanName = name.trim().replace(/^\/+/, "")
    if (whose === SHARED) {
      return { path: `/memories/${cleanName}` }
    }
    return { path: `/memories/agent/${cleanName}`, agentId: whose }
  }

  const create = useMutation({
    mutationFn: (place: MemoryPlace) => client.createMemoryDocument(place, content),
    onSuccess: async (_result, place) => {
      await queryClient.invalidateQueries({ queryKey: ["memory"] })
      onCreated(place)
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    create.mutate(placeFor())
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
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>New memory document</DialogTitle>
          </DialogHeader>

          <FieldGroup className="py-4">
            <Field>
              <FieldLabel>Who sees it</FieldLabel>
              <Select value={whose} onValueChange={setWhose}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SHARED}>All your agents</SelectItem>
                  {agents.data?.map((agent) => (
                    <SelectItem key={agent.id} value={agent.id}>
                      Only {agent.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel htmlFor="memory-name">Name</FieldLabel>
              <Input
                id="memory-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. GOALS.md or PEOPLE/Sam.md"
                autoFocus
                required
              />
              <FieldDescription>Saved as {placeFor().path}</FieldDescription>
            </Field>

            <Textarea
              aria-label="Content"
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={12}
              spellCheck={false}
              className="font-mono text-source-sm"
            />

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
            <Button type="submit" disabled={create.isPending || name.trim() === ""}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
