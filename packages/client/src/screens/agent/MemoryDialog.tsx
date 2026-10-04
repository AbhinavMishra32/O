/**
 * Read, edit or delete one memory document, or create a new one.
 *
 * existingName = null means "new document": the dialog asks for a name.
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
  Skeleton,
  Textarea,
} from "@opaline/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { useMemory } from "./use-agent.ts"

export function MemoryDialog({
  agentId,
  existingName,
  onClose,
}: {
  agentId: string
  existingName: string | null
  onClose: () => void
}) {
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
        {existingName === null ? (
          <MemoryForm agentId={agentId} existingName={null} savedContent="" onClose={onClose} />
        ) : (
          <ExistingMemory agentId={agentId} name={existingName} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Loads the document, then shows the form. */
function ExistingMemory({ agentId, name, onClose }: { agentId: string; name: string; onClose: () => void }) {
  const document = useMemory(agentId, name)

  if (document.isPending) {
    return <Skeleton className="h-64" />
  }
  if (document.error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{document.error.message}</AlertDescription>
      </Alert>
    )
  }
  return (
    <MemoryForm
      agentId={agentId}
      existingName={name}
      savedContent={document.data.content}
      onClose={onClose}
    />
  )
}

function MemoryForm({
  agentId,
  existingName,
  savedContent,
  onClose,
}: {
  agentId: string
  existingName: string | null
  savedContent: string
  onClose: () => void
}) {
  const client = useClient()
  const queryClient = useQueryClient()
  const [content, setContent] = useState(savedContent)
  const isNew = existingName === null

  async function refreshAndClose() {
    await queryClient.invalidateQueries({ queryKey: ["agents", agentId, "memory"] })
    onClose()
  }

  const save = useMutation({
    mutationFn: (input: { name: string; content: string }) =>
      client.saveMemory(agentId, input.name, input.content),
    onSuccess: refreshAndClose,
  })

  const remove = useMutation({
    mutationFn: (name: string) => client.deleteMemory(agentId, name),
    onSuccess: refreshAndClose,
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    let name = existingName
    if (name === null) {
      const form = new FormData(event.currentTarget)
      name = String(form.get("name") ?? "").trim()
    }
    save.mutate({ name, content })
  }

  const error = save.error ?? remove.error

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle className="font-mono">{isNew ? "New memory document" : existingName}</DialogTitle>
      </DialogHeader>

      <FieldGroup className="py-4">
        {isNew && (
          <Field>
            <FieldLabel htmlFor="memory-name">Name</FieldLabel>
            <Input id="memory-name" name="name" maxLength={100} autoFocus required />
            <FieldDescription>
              Like a file name, e.g. user.md. Letters, numbers, ".", "_" and "-".
            </FieldDescription>
          </Field>
        )}

        <Textarea
          aria-label="Content"
          value={content}
          onChange={(event) => setContent(event.target.value)}
          rows={16}
          spellCheck={false}
          className="font-mono text-source-sm"
        />

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}
      </FieldGroup>

      <DialogFooter>
        {existingName !== null && (
          <Button
            type="button"
            variant="destructive"
            className="mr-auto"
            disabled={remove.isPending}
            onClick={() => remove.mutate(existingName)}
          >
            Delete
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending || (!isNew && content === savedContent)}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  )
}
