/**
 * What controls have in common, so a field, a select and a button answer alike.
 *
 *   focusHalo      keyboard focus on anything you press: a soft halo
 *   fieldSurface   anything you type or choose in: white, one line around it,
 *                  and on focus a blue edge inside the same halo
 *
 * The colours are tokens (--focus-halo, --field, --input, --ring); without a
 * theme they fall back to Opaline's.
 *
 * Used by: button, input, textarea, input-group, select, switch, toggle, segmented, view-switch
 */
export const focusHalo =
  "outline-none focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo,var(--ring))]"

export const fieldSurface = [
  "rounded-md border-1 border-input bg-[var(--field,var(--card))] shadow-[var(--shadow-card)]",
  "transition-[border-color,box-shadow] duration-[var(--motion-state,150ms)] outline-none",
  "focus-visible:border-ring focus-visible:inset-ring-1 focus-visible:inset-ring-ring focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo,var(--ring))]",
  "aria-invalid:border-destructive aria-invalid:focus-visible:inset-ring-destructive aria-invalid:focus-visible:ring-[color:var(--danger-halo,var(--destructive))]",
].join(" ")
