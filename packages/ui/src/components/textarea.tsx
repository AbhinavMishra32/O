import * as React from "react"

import { cn } from "../lib/utils"
import { fieldSurface } from "./control"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        fieldSurface,
        "flex field-sizing-content min-h-16 w-full px-3 py-2 text-base placeholder:text-[var(--placeholder,var(--muted-foreground))] disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 md:text-sm",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
