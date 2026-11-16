/**
 * What you wrote while the agent works, inside the composer until it reads it:
 *
 *   ┌──────────────────────────────────────────────┐
 *   │ Next step    only the first page      ✎  ✕   │
 *   │ After this   then write it up      ↑  ✎  ✕   │
 *   ├──────────────────────────────────────────────┤
 *   │ Message…                                     │
 *
 * ↑ sends a follow-up now · ✎ takes it back into the composer · ✕ takes it back.
 *
 * Used by: screens/chat/ChatPage.tsx
 * Built:   5.10
 */
import type { QueuedMessageInfo } from "@app/protocol"
import { Button } from "@app/ui"
import { ArrowUp, Pencil, X } from "lucide-react"

export function WaitingMessages({
  queued,
  onSendNow,
  onEdit,
  onRemove,
}: {
  queued: QueuedMessageInfo[]
  onSendNow: (message: QueuedMessageInfo) => void
  onEdit: (message: QueuedMessageInfo) => void
  onRemove: (message: QueuedMessageInfo) => void
}) {
  if (queued.length === 0) {
    return null
  }

  return (
    <ul
      aria-label="Waiting for the agent"
      className="flex max-h-40 flex-col overflow-y-auto border-b border-border px-2 py-1"
    >
      {queued.map((message) => (
        <li key={message.id} className="flex items-center gap-2 py-0.5 pl-1.5 text-thread">
          <span className="w-20 shrink-0 text-ui-sm text-muted-foreground">
            {message.delivery === "steer" ? "Next step" : "After this"}
          </span>
          <span className="min-w-0 flex-1 truncate" title={message.text}>
            {message.text}
          </span>
          {message.delivery === "follow_up" && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Send now"
              title="Send now"
              onClick={() => onSendNow(message)}
            >
              <ArrowUp />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Edit"
            title="Edit"
            onClick={() => onEdit(message)}
          >
            <Pencil />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Take back"
            title="Take back"
            onClick={() => onRemove(message)}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  )
}
