import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "../lib/utils"

/**
 * A small label. Achromatic by default — colour in Opaline is reserved for a
 * verdict, so `success`, `warning` and `destructive` mean exactly that and
 * nothing decorative.
 */
const badgeVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full px-2 text-xs font-medium whitespace-nowrap transition-colors [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-foreground/6 text-secondary-foreground dark:bg-foreground/9",
        outline: "border border-border-strong text-foreground",
        muted: "bg-muted text-muted-foreground",
        success: "bg-[color-mix(in_oklab,var(--success)_10%,transparent)] text-success",
        warning: "bg-[color-mix(in_oklab,var(--warning)_12%,transparent)] text-warning",
        destructive: "bg-destructive/9 text-destructive dark:bg-destructive/15",
      },
    },
    defaultVariants: { variant: "secondary" },
  }
)

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"
  return <Comp data-slot="badge" data-variant={variant} className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
