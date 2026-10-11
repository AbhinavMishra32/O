/**
 * The Memory page (#/memory): everything your agents remember about you.
 *
 *   ┌ list ──────────────┐ ┌ the open document ────────────────────┐
 *   │ Shared             │ │ USER.md   Shared with all your agents │
 *   │   USER.md          │ │ [Document | History]                  │
 *   │   PEOPLE/Sam.md    │ │                                       │
 *   │ Researcher's own   │ │   the text, editable; or every change │
 *   │   AGENT.md         │ │   with who made it and what it did    │
 *   │ Deleted            │ │                                       │
 *   └────────────────────┘ └───────────────────────────────────────┘
 *
 * It refreshes by itself when an agent saves something mid-chat.
 *
 * Uses:    screens/memory/* , use-memory.ts
 * Used by: App.tsx (the /memory route)
 * Built:   4.5 (replaces 2.7's Memory card on the agent page)
 */
import {
  Alert,
  AlertDescription,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Skeleton,
} from "@opaline/ui"
import { useState } from "react"
import type { MemoryPlace } from "../../lib/types.ts"
import { DocumentList } from "./DocumentList.tsx"
import { DocumentPanel } from "./DocumentPanel.tsx"
import { NewDocumentDialog } from "./NewDocumentDialog.tsx"
import { useMemoryDocuments, useMemoryLive } from "./use-memory.ts"

export function MemoryPage() {
  useMemoryLive()
  const documents = useMemoryDocuments()
  const [selected, setSelected] = useState<MemoryPlace | null>(null)
  const [creating, setCreating] = useState(false)

  // The open document's entry in the list (it may have just been deleted or restored).
  const info = documents.data?.find(
    (document) =>
      selected !== null &&
      document.path === selected.path &&
      (document.agentId ?? undefined) === selected.agentId,
  )

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-content-title font-semibold">Memory</h1>
          <p className="text-ui text-muted-foreground">
            What your agents remember about you. They write it themselves; you can change anything.
          </p>
        </div>
        <Button variant="outline" onClick={() => setCreating(true)}>
          New document
        </Button>
      </div>

      {documents.isPending && <Skeleton className="h-64" />}
      {documents.error && (
        <Alert variant="destructive">
          <AlertDescription>{documents.error.message}</AlertDescription>
        </Alert>
      )}

      {documents.data && documents.data.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing yet</EmptyTitle>
            <EmptyDescription>
              Tell an agent something about yourself, like how you like answers, and it'll keep a note here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {documents.data && documents.data.length > 0 && (
        <div className="grid grid-cols-[16rem_minmax(0,1fr)] gap-8">
          <DocumentList documents={documents.data} selected={selected} onSelect={setSelected} />
          <div className="min-w-0">
            {selected !== null && info ? (
              <DocumentPanel key={`${info.agentId ?? ""}:${info.path}`} place={selected} info={info} />
            ) : (
              <p className="pt-2 text-ui text-muted-foreground">
                Pick a document to read, edit or see its history.
              </p>
            )}
          </div>
        </div>
      )}

      {creating && (
        <NewDocumentDialog
          onCreated={(place) => {
            setCreating(false)
            setSelected(place)
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  )
}
