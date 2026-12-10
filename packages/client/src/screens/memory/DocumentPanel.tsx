/**
 * The open document: its name, who can see it, and two views of it:
 *
 *   Document   the text, editable (DocumentEditor)
 *   History    every change, who made it, what it changed (HistoryList)
 *
 * A deleted document has only its history, where it can be restored.
 *
 * Uses:    screens/memory/DocumentEditor.tsx, HistoryList.tsx, use-memory.ts
 * Used by: screens/memory/MemoryPage.tsx
 * Built:   4.5
 */
import { Alert, AlertDescription, Segmented, Skeleton } from "@app/ui"
import { useState } from "react"
import type { MemoryDocumentInfo, MemoryPlace } from "../../lib/types.ts"
import { DocumentEditor } from "./DocumentEditor.tsx"
import { HistoryList } from "./HistoryList.tsx"
import { useMemoryDocument } from "./use-memory.ts"
import { shortName, whoseWords } from "./words.ts"

type View = "document" | "history"

export function DocumentPanel({ place, info }: { place: MemoryPlace; info: MemoryDocumentInfo }) {
  const [view, setView] = useState<View>("document")
  const document = useMemoryDocument(place, !info.deleted)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col">
          <h2 className="truncate font-mono text-ui font-medium">{shortName(info.path)}</h2>
          <p className="text-ui-sm text-muted-foreground">
            {info.deleted
              ? "Deleted · restore it from its history"
              : `${whoseWords(info)} · version ${info.version}`}
          </p>
        </div>
        {!info.deleted && (
          <Segmented<View>
            ariaLabel="View"
            value={view}
            onChange={setView}
            options={[
              { value: "document", label: "Document" },
              { value: "history", label: "History" },
            ]}
          />
        )}
      </div>

      {info.deleted || view === "history" ? (
        <HistoryList place={place} currentVersion={info.deleted ? null : info.version} />
      ) : (
        <>
          {document.isPending && <Skeleton className="h-80 rounded-2xl" />}
          {document.error && (
            <Alert variant="destructive">
              <AlertDescription>{document.error.message}</AlertDescription>
            </Alert>
          )}
          {document.data && <DocumentEditor place={place} document={document.data} />}
        </>
      )}
    </div>
  )
}
