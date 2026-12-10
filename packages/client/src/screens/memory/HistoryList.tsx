/**
 * A document's history, newest first. Each change says what it was, who
 * made it (you, or which agent), when, and in which chat; open it to see the
 * lines it added and removed, and restore the document to it.
 *
 *   v4  Edited by Assistant · 2 hours ago · in a chat     +1 −1
 *         - Lives in Berlin.
 *         + Lives in Munich.
 *                                         [Restore this version]
 *
 * Uses:    lib/client.ts, screens/memory/use-memory.ts, @app/ui (LineDiffView)
 * Used by: screens/memory/DocumentPanel.tsx
 * Built:   4.5
 */
import {
  Alert,
  AlertDescription,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DiffCounts,
  LineDiffView,
  Skeleton,
} from "@app/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { useClient } from "../../lib/context.tsx"
import type { MemoryChange, MemoryPlace } from "../../lib/types.ts"
import { useMemoryHistory, useMemoryVersion } from "./use-memory.ts"
import { changeWords, whenWords } from "./words.ts"

export function HistoryList({
  place,
  currentVersion,
}: {
  place: MemoryPlace
  currentVersion: number | null
}) {
  const history = useMemoryHistory(place)

  if (history.isPending) {
    return <Skeleton className="h-32 rounded-2xl" />
  }
  if (history.error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{history.error.message}</AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl bg-card shadow-[0_0_0_var(--hairline)_var(--border-surface-strong)]">
      {history.data.map((change) => (
        <ChangeRow
          key={change.version}
          place={place}
          change={change}
          isCurrent={change.version === currentVersion}
        />
      ))}
    </div>
  )
}

function ChangeRow({
  place,
  change,
  isCurrent,
}: {
  place: MemoryPlace
  change: MemoryChange
  isCurrent: boolean
}) {
  const [open, setOpen] = useState(false)

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors hover:bg-[var(--card-hover)] focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo)] focus-visible:ring-inset">
        <span className="w-8 shrink-0 font-mono text-ui-sm text-muted-foreground">v{change.version}</span>
        <span className="min-w-0 flex-1 truncate text-ui">
          {changeWords(change)}
          <span className="text-muted-foreground"> · {whenWords(change.createdAt)}</span>
        </span>
        <DiffCounts added={change.added} removed={change.removed} className="text-ui-sm" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        {open && <ChangeDetail place={place} change={change} isCurrent={isCurrent} />}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** What the change did, why, where it came from, and Restore. */
function ChangeDetail({
  place,
  change,
  isCurrent,
}: {
  place: MemoryPlace
  change: MemoryChange
  isCurrent: boolean
}) {
  const client = useClient()
  const queryClient = useQueryClient()
  const version = useMemoryVersion(place, change.version, true)

  const restore = useMutation({
    mutationFn: () => client.restoreMemoryDocument(place, change.version),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["memory"] }),
  })

  return (
    <div className="flex flex-col gap-2 px-4 pb-4">
      {change.reason !== "" && <p className="text-ui-sm text-muted-foreground">“{change.reason}”</p>}

      {change.agentId !== null && change.chatId !== null && (
        <Link
          to="/agents/$agentId/chats/$chatId"
          params={{ agentId: change.agentId, chatId: change.chatId }}
          className="text-ui-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Open the chat it came from
        </Link>
      )}

      {version.isPending && <Skeleton className="h-16" />}
      {version.data && (
        <div className="overflow-hidden rounded-md border border-border bg-background">
          <LineDiffView
            before={version.data.before}
            after={version.data.after}
            empty={change.operation === "rename" ? `Moved to ${change.path}.` : "The text didn't change."}
          />
        </div>
      )}

      {restore.error && (
        <Alert variant="destructive">
          <AlertDescription>{restore.error.message}</AlertDescription>
        </Alert>
      )}
      {!isCurrent && (
        <Button
          size="sm"
          variant="outline"
          className="self-end"
          disabled={restore.isPending}
          onClick={() => restore.mutate()}
        >
          Restore this version
        </Button>
      )}
    </div>
  )
}
