/**
 * An agent's chats, and your runs still going.
 *
 * Both are refreshed by the live stream (lib/live.tsx): a new message moves
 * its chat to the top, and a run starting or ending updates "Working…".
 */
import { useQuery } from "@tanstack/react-query"
import { useClient } from "../../lib/context.tsx"

export function useChats(agentId: string) {
  const client = useClient()
  return useQuery({
    queryKey: ["agents", agentId, "chats"],
    queryFn: () => client.chats(agentId),
  })
}

export function useActiveRuns() {
  const client = useClient()
  return useQuery({
    queryKey: ["runs", "active"],
    queryFn: () => client.activeRuns(),
  })
}

/** Whether an agent (or one of its chats) is working right now. */
export function useIsWorking(what: { agentId: string } | { chatId: string }): boolean {
  const runs = useActiveRuns().data ?? []
  return runs.some((run) => {
    const same = "agentId" in what ? run.agentId === what.agentId : run.chatId === what.chatId
    return same && run.status === "running"
  })
}
