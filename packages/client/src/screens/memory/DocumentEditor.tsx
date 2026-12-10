/**
 * One document, editable: its text, Save, Take text out, Delete.
 *
 * Saving sends the version you started from. If an agent wrote a newer one
 * meanwhile, the server refuses (409) and you're asked to reload, so your edit
 * never silently replaces the agent's.
 *
 * The page refreshes live, so a newer version can arrive while this is open:
 * with no unsaved edits, the editor simply shows it; with unsaved edits, it
 * keeps yours, and Save then asks you to reload.
 *
 * Uses:    lib/client.ts, screens/memory/use-memory.ts, screens/memory/RedactDialog.tsx
 * Used by: screens/memory/DocumentPanel.tsx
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
  Textarea,
} from "@app/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { ApiError } from "../../lib/client.ts"
import { useClient } from "../../lib/context.tsx"
import type { MemoryDocument, MemoryPlace } from "../../lib/types.ts"
import { RedactDialog } from "./RedactDialog.tsx"
import { shortName } from "./words.ts"

export function DocumentEditor({ place, document }: { place: MemoryPlace; document: MemoryDocument }) {
  const client = useClient()
  const queryClient = useQueryClient()
  // The version you started from, and what you've typed since.
  const [base, setBase] = useState({ version: document.version, content: document.content })
  const [content, setContent] = useState(document.content)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const hasEdits = content !== base.content

  // A newer version arrived (an agent wrote, or you restored one): show it, unless you're mid-edit.
  useEffect(() => {
    if (document.version !== base.version && !hasEdits) {
      setBase({ version: document.version, content: document.content })
      setContent(document.content)
    }
  }, [document.version, document.content, base.version, hasEdits])
  const [redacting, setRedacting] = useState(false)

  function refresh() {
    return queryClient.invalidateQueries({ queryKey: ["memory"] })
  }

  const save = useMutation({
    mutationFn: () => client.saveMemoryDocument(place, content, base.version),
    onSuccess: async () => {
      // Your edit is the next version.
      setBase({ version: base.version + 1, content })
      await refresh()
    },
  })

  const remove = useMutation({
    mutationFn: () => client.deleteMemoryDocument(place),
    onSuccess: async () => {
      setConfirmingDelete(false)
      await refresh()
    },
  })

  // An agent wrote a newer version while you were editing.
  const changedMeanwhile = save.error instanceof ApiError && save.error.status === 409

  async function reload() {
    save.reset()
    const fresh = await client.memoryDocument(place)
    setBase({ version: fresh.version, content: fresh.content })
    setContent(fresh.content)
    await refresh()
  }

  return (
    <div className="flex flex-col gap-3">
      <Textarea
        aria-label="Content"
        value={content}
        onChange={(event) => setContent(event.target.value)}
        rows={18}
        spellCheck={false}
        className="font-mono text-source-sm"
      />

      {changedMeanwhile && (
        <Alert>
          <AlertDescription className="flex items-center justify-between gap-3">
            <span>
              An agent changed this while you were editing it. Reload to see its version (your edit is lost).
            </span>
            <Button size="sm" variant="outline" onClick={reload}>
              Reload
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {save.error && !changedMeanwhile && (
        <Alert variant="destructive">
          <AlertDescription>{save.error.message}</AlertDescription>
        </Alert>
      )}

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          className="text-destructive hover:text-destructive"
          onClick={() => setConfirmingDelete(true)}
        >
          Delete
        </Button>
        <Button variant="outline" onClick={() => setRedacting(true)}>
          Take text out…
        </Button>
        <Button className="ml-auto" disabled={save.isPending || !hasEdits} onClick={() => save.mutate()}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </div>

      <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {shortName(document.path)}?</DialogTitle>
            <DialogDescription>
              Your agents stop seeing it. Its history is kept, so you can restore it.
            </DialogDescription>
          </DialogHeader>
          {remove.error && (
            <Alert variant="destructive">
              <AlertDescription>{remove.error.message}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmingDelete(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {redacting && <RedactDialog place={place} onClose={() => setRedacting(false)} />}
    </div>
  )
}
