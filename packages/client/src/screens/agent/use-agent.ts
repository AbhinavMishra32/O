/**
 * One agent, and one of its files.
 *
 * Query keys start with "agents", so invalidating ["agents"] after any change
 * refreshes the list on Home, this agent, and its files together.
 */
import { useQuery } from "@tanstack/react-query"
import { useClient } from "../../lib/context.tsx"
import type { AgentFileName } from "../../lib/types.ts"

export function useAgent(agentId: string) {
  const client = useClient()
  return useQuery({
    queryKey: ["agents", agentId],
    queryFn: () => client.agent(agentId),
  })
}

export function useAgentFile(agentId: string, fileName: AgentFileName) {
  const client = useClient()
  return useQuery({
    queryKey: ["agents", agentId, "files", fileName],
    queryFn: () => client.agentFile(agentId, fileName),
  })
}
