import * as React from "react"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import { cn } from "../lib/utils"

/* A small dark chip on either ground: an 8px corner, 12px medium type, a
   hairline (`.op-tooltip`). It fades in with a hair of scale, 150ms in and 125
   out: a half-beat slower than a menu, because it is answering a question
   rather than obeying a click.

   Radix keeps the node mounted through its exit (Presence waits for the
   animation), so the close animates too — but it reports state as
   `data-state="delayed-open" | "instant-open" | "closed"`, never the
   `data-open` / `data-closed` attributes Base UI uses. Tailwind compiles the
   short `data-open:` form to `[data-open]`, so spelling these out is what makes
   them fire at all. */

function TooltipProvider({
  delayDuration = 150,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 4,
  collisionPadding = 8,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        className={cn(
          "op-tooltip z-50 inline-flex w-fit max-w-xs origin-(--radix-tooltip-content-transform-origin) items-center gap-1.5 rounded-md bg-[var(--tooltip,var(--foreground))] px-2 py-1 text-xs font-medium text-[var(--tooltip-foreground,var(--background))] duration-[var(--motion-tooltip-in,150ms)] ease-[var(--ease-surface,ease)] select-none",
          "has-data-[slot=kbd]:pr-1.5",
          "data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-[0.97]",
          "data-[state=instant-open]:animate-in data-[state=instant-open]:fade-in-0 data-[state=instant-open]:zoom-in-[0.97]",
          "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.97] data-[state=closed]:duration-[var(--motion-tooltip-out,125ms)]",
          "data-[side=bottom]:slide-in-from-top-0.5 data-[side=top]:slide-in-from-bottom-0.5 data-[side=left]:slide-in-from-right-0.5 data-[side=right]:slide-in-from-left-0.5",
          className
        )}
        collisionPadding={collisionPadding}
        data-slot="tooltip-content"
        side={side}
        sideOffset={sideOffset}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

/**
 * The keys that do the same thing as the control you are pointing at: 18px tall,
 * never narrower than 20px, so a single letter still reads as a key.
 *
 * `data-slot="kbd"` is load-bearing — the tooltip closes up its right edge only
 * when it can see one of these inside it.
 */
function TooltipKeys({ className, children, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "pointer-events-none inline-flex h-4.5 w-fit min-w-5 items-center justify-center gap-1 rounded-xs bg-[var(--tooltip-key,var(--muted))] px-1 font-sans text-2xs font-medium text-[var(--tooltip-key-foreground,var(--muted-foreground))] select-none [&_svg:not([class*='size-'])]:size-3",
        className
      )}
      data-slot="kbd"
      {...props}
    >
      {children}
    </kbd>
  )
}

export { Tooltip, TooltipContent, TooltipKeys, TooltipProvider, TooltipTrigger }
