import * as React from "react";
import { Switch as SwitchPrimitive } from "radix-ui";

import { cn } from "../lib/utils";
import { focusHalo } from "./control";

/**
 * A switch, for a setting that is simply on or off.
 *
 * The page's other controls are segmented: they pick between named options, and
 * a two-segment control forced to mean on/off makes the reader parse a choice
 * where there is only a state.
 *
 * A grey track with a white round knob; on, the track is blue. The knob crosses
 * in 120ms and the colour follows on the same curve.
 */
function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & { size?: "default" | "sm" }) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "peer relative inline-flex shrink-0 cursor-pointer items-center rounded-full",
        /* `sm` is the menu-row size. */
        size === "sm" ? "[--knob:0.75rem] h-4 w-7" : "[--knob:1rem] h-5 w-9",
        "bg-[var(--switch-off,var(--border-strong))] data-[state=checked]:bg-[var(--brand)]",
        "transition-colors duration-[var(--motion-state,150ms)] ease-[var(--ease-surface,ease)] motion-reduce:transition-none",
        "disabled:cursor-default disabled:opacity-50",
        focusHalo,
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          "pointer-events-none absolute top-0.5 left-0.5 block size-(--knob) rounded-full bg-white shadow-[var(--shadow-sheet)]",
          "data-[state=checked]:left-[calc(100%-var(--knob)-0.125rem)]",
          "transition-[left] duration-[var(--motion-fast,120ms)] ease-[var(--ease-surface,ease)] motion-reduce:transition-none",
        )}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
