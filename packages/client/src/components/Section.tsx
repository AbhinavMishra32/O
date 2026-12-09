/**
 * One group of settings: its name, a white card of rows, and a note under it.
 *
 *   API keys
 *   ╭──────────────────────────────╮
 *   │ Anthropic            Add key │
 *   │ OpenAI               Add key │
 *   ╰──────────────────────────────╯
 *   Keys are encrypted on the server.
 *
 * RowText is the left side of a row that says what it does: a name, and a line on it.
 *
 * Uses:    @app/ui (Card)
 * Used by: screens/agent/*, screens/providers/*
 */
import { Card } from "@app/ui"
import { type ReactNode, useId } from "react"

export function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h2 id={titleId} className="px-4 text-ui font-medium text-subtle">
        {title}
      </h2>
      <Card>{children}</Card>
      {note && <p className="px-4 text-ui-sm text-pretty text-muted-foreground">{note}</p>}
    </section>
  )
}

export function RowText({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="truncate font-medium">{title}</span>
      {children && <span className="text-pretty text-muted-foreground">{children}</span>}
    </div>
  )
}
