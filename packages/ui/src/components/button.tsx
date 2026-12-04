/**
 * A button. Blue is for the one thing you came to do, red for what can't be
 * undone, white (outline) for the rest, and ghost for icons and quiet actions.
 *
 * Uses: control.ts (focus)
 */
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "../lib/utils"
import { focusHalo } from "./control"

/** A filled button: lit from above, in shade while it's pressed, grey when it can't be. */
const FILLED = cn(
  "bg-(image:--button-sheen) shadow-[var(--button-filled,var(--shadow-card))] active:bg-none active:shadow-[var(--button-filled-pressed,none)]",
  "disabled:border-border disabled:bg-muted disabled:bg-none disabled:shadow-none",
)

const variants = cva(
  cn(
    "group/button inline-flex shrink-0 items-center justify-center gap-1 rounded-md border border-transparent text-ui font-medium whitespace-nowrap select-none",
    "transition-[background-color,border-color,color,box-shadow,scale] duration-[var(--motion-fast,120ms)] active:not-aria-[haspopup]:scale-[0.98]",
    "disabled:pointer-events-none disabled:text-[var(--placeholder,var(--muted-foreground))]",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    focusHalo,
  ),
  {
    variants: {
      variant: {
        default: cn(
          FILLED,
          "border-[color:var(--primary-edge,var(--primary))] bg-primary text-primary-foreground hover:border-[color:var(--primary-edge-hover,var(--primary))] hover:bg-[var(--primary-hover,var(--primary))]",
        ),
        outline: cn(
          "border-[color:var(--border-strong)] bg-[var(--field,var(--card))] text-secondary-foreground shadow-[var(--button-plain,var(--shadow-card))]",
          "hover:bg-[var(--card-hover,var(--muted))] hover:text-foreground active:shadow-[var(--button-plain-pressed,none)] aria-expanded:bg-muted",
          "disabled:border-border disabled:bg-muted disabled:shadow-none",
        ),
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary",
        ghost:
          "text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground",
        destructive: cn(
          FILLED,
          "border-[color:var(--danger,var(--destructive))] bg-[var(--danger,var(--destructive))] text-white hover:border-[color:var(--danger-hover,var(--destructive))] hover:bg-[var(--danger-hover,var(--destructive))]",
          "focus-visible:ring-[color:var(--danger-halo,var(--destructive))]",
        ),
        link: "text-muted-foreground hover:text-foreground",
      },
      /* 24, 28, 32 and 36 high. A button that starts with an icon is a little
         tighter on that side: the icon brings its own space. */
      size: {
        default: "h-8 px-3 has-[>svg:first-child]:pl-2.5",
        xs: "h-6 px-2 text-xs has-[>svg:first-child]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-7 px-2.5 text-xs has-[>svg:first-child]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 px-3.5 has-[>svg:first-child]:pl-3",
        icon: "size-8 rounded-sm",
        "icon-xs": "size-6 rounded-sm [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-7 rounded-sm",
        "icon-lg": "size-9 rounded-sm",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/** A button's classes, for a link that looks like one. Merged, so a variant's own edge and corner win. */
function buttonVariants(options?: Parameters<typeof variants>[0]) {
  return cn(variants(options))
}

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof variants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={buttonVariants({ variant, size, className })}
      {...props}
    />
  )
}

export { Button, buttonVariants }
