/**
 * One agent, and its memory.
 *
 * Query keys start with "agents", so invalidating ["agents"] after any change
 * refreshes the list on Home, this agent, and its memory together.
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

export function useMemories(agentId: string) {
  const client = useClient()
  return useQuery({
    queryKey: ["agents", agentId, "memory"],
    queryFn: () => client.memories(agentId),
  })
}

export function useMemory(agentId: string, name: string) {
  const client = useClient()
  return useQuery({
    queryKey: ["agents", agentId, "memory", name],
    queryFn: () => client.memory(agentId, name),
  })
}
