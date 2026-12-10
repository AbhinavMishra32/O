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
 * On a phone the list and the document take turns.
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
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Skeleton,
} from "@app/ui"
import { ChevronLeftIcon, PlusIcon } from "lucide-react"
import { useState } from "react"
import { Page } from "../../components/Page.tsx"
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

  const isOpen = selected !== null && info !== undefined

  return (
    <Page
      title="Memory"
      description="What your agents remember about you. They write it themselves; you can change anything."
      width="wide"
      actions={
        <Button variant="outline" onClick={() => setCreating(true)}>
          <PlusIcon /> New
        </Button>
      }
    >
      {documents.isPending && <Skeleton className="h-64 rounded-2xl" />}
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
        // On a phone it's one or the other: the list, or the document you picked.
        <div className="grid gap-8 md:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[15rem_minmax(0,1fr)]">
          <div className={cn(isOpen && "max-md:hidden")}>
            <DocumentList documents={documents.data} selected={selected} onSelect={setSelected} />
          </div>
          <div className="min-w-0">
            {selected !== null && info ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mb-2 -ml-2 md:hidden"
                  onClick={() => setSelected(null)}
                >
                  <ChevronLeftIcon /> All documents
                </Button>
                <DocumentPanel key={`${info.agentId ?? ""}:${info.path}`} place={selected} info={info} />
              </>
            ) : (
              <p className="pt-2 text-ui text-muted-foreground max-md:hidden">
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
    </Page>
  )
}
