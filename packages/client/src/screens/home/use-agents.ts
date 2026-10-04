/** This user's agents, fetched once and shared by every screen that needs them. */
import { useQuery } from "@tanstack/react-query"
import { useClient } from "../../lib/context.tsx"

export function useAgents() {
  const client = useClient()
  return useQuery({
    queryKey: ["agents"],
    queryFn: () => client.agents(),
  })
}
