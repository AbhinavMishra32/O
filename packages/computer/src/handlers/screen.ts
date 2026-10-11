/**
 * screen.*: a screen for each agent, on a Linux computer with a desktop.
 *
 *   screen.open      starts the agent's own display if it isn't running (Xvfb :N,
 *                    a window manager, a VNC server on it), and its browser
 *   screen.capture   a screenshot, PNG
 *   screen.act       click, type, scroll, keys (xdotool on that display)
 *   screen.view      the display's VNC stream, for watching live and taking over (5.7)
 *
 * Each agent gets its own display so several can browse at once. Browser
 * sign-ins belong to the computer, shared by your agents (how they're shared
 * across displays is decided in 5.6).
 *
 * Uses:    handler.ts, Xvfb, xdotool, a VNC server (in our image)
 * Used by: serve.ts (only where the computer has a desktop)
 * Built:   5.6 · screen.view 5.7
 */
import type { Handler } from "../handler.ts"

export interface ScreenHandlers {
  "screen.open": Handler<"screen.open">
  "screen.capture": Handler<"screen.capture">
  "screen.act": Handler<"screen.act">
  "screen.view": Handler<"screen.view">
}

export function screenHandlers(): ScreenHandlers {
  const notBuilt = async (): Promise<never> => {
    throw new Error("not built yet: 5.6")
  }
  return {
    "screen.open": notBuilt,
    "screen.capture": notBuilt,
    "screen.act": notBuilt,
    "screen.view": notBuilt,
  }
}
