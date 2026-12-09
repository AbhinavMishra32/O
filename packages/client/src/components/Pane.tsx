/**
 * One sheet of the app, laid on the window's tinted ground: rounded, with a
 * hairline around it. On a phone there's no ground: the pane is the screen.
 */
import { cn } from "@app/ui"
import type { ComponentProps } from "react"

export function Pane({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      className={cn(
        "relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-background",
        "md:rounded-xl md:shadow-[0_0_0_var(--hairline)_var(--border-surface-strong),var(--shadow-card)]",
        className,
      )}
      {...props}
    />
  )
}
