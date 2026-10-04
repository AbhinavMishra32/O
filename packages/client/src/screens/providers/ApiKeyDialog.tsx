/** Paste, replace or remove the API key for one provider. */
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
  FieldGroup,
  FieldLabel,
  Input,
} from "@opaline/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { FormEvent } from "react"
import { useClient } from "../../lib/context.tsx"
import type { ProviderInfo } from "../../lib/types.ts"

export function ApiKeyDialog({
  provider,
  hasKey,
  onClose,
}: {
  provider: ProviderInfo
  hasKey: boolean
  onClose: () => void
}) {
  const client = useClient()
  const queryClient = useQueryClient()
  const keyLabel = provider.keyLabel ?? "API key"

  // After saving or removing, refetch everything (providers, models…) and close.
  async function refreshAndClose() {
    await queryClient.invalidateQueries()
    onClose()
  }

  const save = useMutation({
    mutationFn: (key: string) => client.saveKey(provider.id, key),
    onSuccess: refreshAndClose,
  })
  const remove = useMutation({
    mutationFn: () => client.removeKey(provider.id),
    onSuccess: refreshAndClose,
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const key = String(form.get("key") ?? "")
    save.mutate(key)
  }

  const error = save.error ?? remove.error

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
            <DialogTitle>{provider.name}</DialogTitle>
            <DialogDescription>
              {hasKey ? "Replace or remove the saved key." : `Paste your ${keyLabel}.`}
            </DialogDescription>
          </DialogHeader>

          <FieldGroup className="py-4">
            <Field>
              <FieldLabel htmlFor="key">{keyLabel}</FieldLabel>
              <Input id="key" name="key" type="password" autoComplete="off" autoFocus required />
            </Field>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error.message}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>

          <DialogFooter>
            {hasKey && (
              <Button
                type="button"
                variant="destructive"
                className="mr-auto"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Remove
              </Button>
            )}
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save key"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
