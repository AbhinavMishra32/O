/**
 * The agent's memory: documents it keeps for itself (e.g. "user.md").
 *
 * Empty for a new agent. The agent will write here itself once it has memory
 * tools; you can also add, read, edit and delete documents.
 */
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardRow,
  CardTitle,
  Skeleton,
} from "@opaline/ui"
import { useState } from "react"
import { MemoryDialog } from "./MemoryDialog.tsx"
import { useMemories } from "./use-agent.ts"

/** Which document the dialog is showing: an existing one by name, or a new one. */
type OpenDocument = { kind: "existing"; name: string } | { kind: "new" }

export function MemoryCard({ agentId }: { agentId: string }) {
  const memories = useMemories(agentId)
  const [openDocument, setOpenDocument] = useState<OpenDocument | null>(null)

  const isEmpty = memories.data !== undefined && memories.data.length === 0

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-4">
          <CardTitle>Memory</CardTitle>
          <Button variant="outline" size="sm" onClick={() => setOpenDocument({ kind: "new" })}>
            New document
          </Button>
        </div>
        <CardDescription>Documents the agent keeps for itself between conversations.</CardDescription>
      </CardHeader>

      {memories.isPending && (
        <div className="px-4 pb-4">
          <Skeleton className="h-10" />
        </div>
      )}

      {memories.error && (
        <div className="px-4 pb-4">
          <Alert variant="destructive">
            <AlertDescription>{memories.error.message}</AlertDescription>
          </Alert>
        </div>
      )}

      {isEmpty && <p className="px-4 pb-4 text-ui text-muted-foreground">Nothing yet.</p>}

      <div>
        {memories.data?.map((document) => (
          <CardRow key={document.name}>
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-mono text-source-sm">{document.name}</span>
              <span className="text-ui-sm text-muted-foreground">{formatBytes(document.bytes)}</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setOpenDocument({ kind: "existing", name: document.name })}
            >
              Open
            </Button>
          </CardRow>
        ))}
      </div>

      {openDocument && (
        <MemoryDialog
          agentId={agentId}
          existingName={openDocument.kind === "existing" ? openDocument.name : null}
          onClose={() => setOpenDocument(null)}
        />
      )}
    </Card>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} bytes`
  }
  return `${(bytes / 1000).toFixed(1)} KB`
}
