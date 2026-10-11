/**
 * One agent.
 *
 * Query keys start with "agents", so invalidating ["agents"] after any change
 * refreshes the list on Home and this agent together.
 */
import { useQuery } from "@tanstack/react-query"
import { useClient } from "../../lib/context.tsx"

export function useAgent(agentId: string) {
  const client = useClient()
  return useQuery({
    queryKey: ["agents", agentId],
    queryFn: () => client.agent(agentId),
  })
}
