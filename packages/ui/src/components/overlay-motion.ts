import type { Transition, Variants } from "motion/react";

export type OverlaySide = "top" | "right" | "bottom" | "left";

/**
 * Two kinds of surface open in this app, and they do not move alike. The numbers
 * are the theme's (packages/client/src/theme.css), written out here because
 * motion can't read CSS.
 *
 * Something anchored (a popover, a hover card; menus do the same in CSS) is a
 * list that was always going to be under the pointer: 120ms in, 80ms out, a hair
 * of scale and two pixels of travel from its trigger. Anything you have time to
 * watch is a menu you are waiting on.
 *
 * A dialog has no trigger to grow out of and covers what you were reading, so it
 * takes 250ms to settle and 200ms to leave. No blur on either: an animated
 * `filter` repaints the whole sheet every frame.
 */

/** Fast at first, then easing into rest. */
const EASE_OUT = [0.22, 1, 0.36, 1] as const;
/** The way out: leaves quickly and does not linger. */
const EASE_IN = [0.4, 0, 1, 1] as const;

const MENU_ENTER: Transition = { duration: 0.12, ease: EASE_OUT };
const MENU_LEAVE: Transition = { duration: 0.08, ease: EASE_IN };
const MENU_TRAVEL = 2;

const DIALOG_ENTER: Transition = { duration: 0.25, ease: EASE_OUT };
const DIALOG_LEAVE: Transition = { duration: 0.2, ease: EASE_IN };
const DIALOG_SCALE = 0.97;

/** Reduced motion keeps the fade and drops everything that moves — including the
 *  blur, which is motion by another name for anyone who asked not to have any. */
function stillVariants(): Variants {
  return {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.1 } },
    exit: { opacity: 0, transition: { duration: 0.1 } },
  };
}

/** Offset pointing back toward the trigger, so the surface arrives out of it. */
function towardTrigger(side: OverlaySide, distance: number): { x: number; y: number } {
  switch (side) {
    case "top":
      return { x: 0, y: distance };
    case "bottom":
      return { x: 0, y: -distance };
    case "left":
      return { x: distance, y: 0 };
    case "right":
      return { x: -distance, y: 0 };
  }
}

/**
 * An anchored surface: menus, submenus, popovers, hover cards.
 *
 * The surface moves as one object. Its contents ride along and never animate
 * themselves — rows that fade in on their own clock read as still loading, and
 * on the way out as coming apart.
 */
export function overlaySurfaceVariants(options: {
  side?: OverlaySide;
  reduced?: boolean;
} = {}): Variants {
  const { side = "bottom", reduced = false } = options;
  if (reduced) return stillVariants();

  const { x, y } = towardTrigger(side, MENU_TRAVEL);

  return {
    hidden: { opacity: 0, scale: 0.98, x, y },
    visible: { opacity: 1, scale: 1, x: 0, y: 0, transition: MENU_ENTER },
    exit: { opacity: 0, scale: 0.99, x: 0, y: 0, transition: MENU_LEAVE },
  };
}

/** A dialog: it comes forward in place, and goes back the same way. */
export function modalContentVariants(reduced = false): Variants {
  if (reduced) return stillVariants();

  return {
    hidden: { opacity: 0, scale: DIALOG_SCALE },
    visible: { opacity: 1, scale: 1, transition: DIALOG_ENTER },
    exit: { opacity: 0, scale: DIALOG_SCALE, transition: DIALOG_LEAVE },
  };
}

/** The scrim. Nothing but opacity — a backdrop-filter that animates costs a
 *  repaint of the whole window, every frame, behind the thing you are looking at. */
export function modalOverlayVariants(): Variants {
  return {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: DIALOG_ENTER },
    exit: { opacity: 0, transition: DIALOG_LEAVE },
  };
}
