/**
 * An agent's mark: its initial on its own colour, the same colour as its
 * cursor (lib/agent-hue.ts). A small dot on it means it's working.
 */
import { cn } from "@app/ui"
import { agentHue } from "../lib/agent-hue.ts"

const SIZES = {
  sm: "size-5 rounded-sm text-2xs",
  md: "size-9 rounded-lg text-md",
  lg: "size-14 rounded-2xl text-2xl",
}

export function AgentMark({
  agent,
  size = "sm",
  working = false,
}: {
  agent: { id: string; name: string }
  size?: keyof typeof SIZES
  working?: boolean
}) {
  const initial = [...agent.name.trim()][0] ?? "?"
  return (
    <span
      aria-hidden
      className={cn(
        "relative grid shrink-0 place-items-center font-semibold text-white select-none",
        SIZES[size],
      )}
      style={{ background: agentHue(agent.id) }}
    >
      {initial.toUpperCase()}
      {working && (
        <span className="absolute -right-0.5 -bottom-0.5 size-2 animate-pulse rounded-full bg-success ring-2 ring-background" />
      )}
    </span>
  )
}
