/**
 * Take a piece of text out of a document for good: from the document and
 * every earlier version of it. It becomes "[redacted]". Who changed what,
 * and when, stays. For things that should never have been kept: an
 * address, a password.
 *
 * Uses:    lib/client.ts
 * Used by: screens/memory/DocumentEditor.tsx
 * Built:   4.5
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
  FieldLabel,
  Input,
} from "@opaline/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import type { MemoryPlace } from "../../lib/types.ts"

export function RedactDialog({ place, onClose }: { place: MemoryPlace; onClose: () => void }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const [text, setText] = useState("")

  const redact = useMutation({
    mutationFn: () => client.redactMemoryDocument(place, text),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["memory"] })
      onClose()
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    redact.mutate()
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
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Take text out</DialogTitle>
            <DialogDescription>
              Removes it from this document and every earlier version, for good. It's replaced with
              "[redacted]". The record of who changed what stays.
            </DialogDescription>
          </DialogHeader>

          <Field>
            <FieldLabel htmlFor="redact-text">Text</FieldLabel>
            <Input
              id="redact-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="e.g. 12 Elm Street"
              autoFocus
              required
            />
          </Field>

          {redact.error && (
            <Alert variant="destructive">
              <AlertDescription>{redact.error.message}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={redact.isPending || text === ""}>
              Take it out
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
