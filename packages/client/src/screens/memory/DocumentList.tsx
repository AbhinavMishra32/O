/**
 * Every memory document, grouped by who can see it:
 *
 *   Shared            USER.md, GOALS.md, PEOPLE/Sam.md…
 *   Researcher's own  AGENT.md, notes.md…
 *   Deleted           (restore them from their history)
 *
 * Uses:    lib/types.ts, screens/memory/words.ts
 * Used by: screens/memory/MemoryPage.tsx
 * Built:   4.5
 */
import { Button, cn } from "@app/ui"
import type { MemoryDocumentInfo, MemoryPlace } from "../../lib/types.ts"
import { formatBytes, shortName } from "./words.ts"

interface Group {
  title: string
  documents: MemoryDocumentInfo[]
}

export function DocumentList({
  documents,
  selected,
  onSelect,
}: {
  documents: MemoryDocumentInfo[]
  selected: MemoryPlace | null
  onSelect: (place: MemoryPlace) => void
}) {
  return (
    <nav className="flex flex-col gap-4">
      {groupsOf(documents).map((group) => (
        <div key={group.title} className="flex flex-col gap-0.5">
          <p className="px-2.5 pb-1 text-ui-sm font-medium text-subtle">{group.title}</p>
          {group.documents.map((document) => {
            const place = placeOf(document)
            const isSelected =
              selected !== null && selected.path === place.path && selected.agentId === place.agentId
            return (
              <Button
                key={`${document.agentId ?? ""}:${document.path}`}
                variant="ghost"
                size="sm"
                className={cn(
                  "justify-between gap-3 rounded-lg max-md:h-11",
                  isSelected &&
                    "bg-[var(--sidebar-accent-active)] text-foreground hover:bg-[var(--sidebar-accent-active)]",
                )}
                onClick={() => onSelect(place)}
                aria-label={document.deleted ? `${document.path} (deleted)` : document.path}
              >
                <span className={cn("truncate font-mono text-source-sm", document.deleted && "line-through")}>
                  {shortName(document.path)}
                </span>
                {!document.deleted && (
                  <span className="shrink-0 text-ui-sm font-normal text-subtle">
                    {formatBytes(document.bytes)}
                  </span>
                )}
              </Button>
            )
          })}
        </div>
      ))}
    </nav>
  )
}

/** Where a listed document is, to open it. */
export function placeOf(document: Pick<MemoryDocumentInfo, "path" | "agentId">): MemoryPlace {
  if (document.agentId === null) {
    return { path: document.path }
  }
  return { path: document.path, agentId: document.agentId }
}

/** Shared first, then each agent's own (by name), then everything deleted. */
function groupsOf(documents: MemoryDocumentInfo[]): Group[] {
  const shared: MemoryDocumentInfo[] = []
  const byAgent = new Map<string, MemoryDocumentInfo[]>()
  const deleted: MemoryDocumentInfo[] = []

  for (const document of documents) {
    if (document.deleted) {
      deleted.push(document)
    } else if (document.agentId === null) {
      shared.push(document)
    } else {
      const title = `${document.agentName ?? "A deleted agent"}'s own`
      const list = byAgent.get(title) ?? []
      list.push(document)
      byAgent.set(title, list)
    }
  }

  const groups: Group[] = []
  if (shared.length > 0) {
    groups.push({ title: "Shared", documents: shared })
  }
  const titles = [...byAgent.keys()].sort()
  for (const title of titles) {
    groups.push({ title, documents: byAgent.get(title) ?? [] })
  }
  if (deleted.length > 0) {
    groups.push({ title: "Deleted", documents: deleted })
  }
  return groups
}
