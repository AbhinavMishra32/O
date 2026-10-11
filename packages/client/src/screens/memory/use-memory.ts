/**
 * Your memory, from the server, kept fresh.
 *
 * Every query key starts with "memory", so invalidating ["memory"] after a
 * change refreshes the list, the open document and its history together.
 *
 * Agents change memory too, in the middle of a chat. useMemoryLive() listens
 * to the live stream and refreshes when a tool finishes or a run ends, so an
 * open Memory page shows what an agent just saved.
 *
 * Uses:    lib/client.ts, lib/live.tsx
 * Used by: screens/memory/*
 * Built:   4.5
 */
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { useClient } from "../../lib/context.tsx"
import { useLive } from "../../lib/live.tsx"
import type { MemoryPlace } from "../../lib/types.ts"

/** The part of a query key that says which document. */
function placeKey(place: MemoryPlace): string[] {
  return [place.path, place.agentId ?? ""]
}

export function useMemoryDocuments() {
  const client = useClient()
  return useQuery({
    queryKey: ["memory", "documents"],
    queryFn: () => client.memoryDocuments(),
  })
}

export function useMemoryDocument(place: MemoryPlace, enabled = true) {
  const client = useClient()
  return useQuery({
    queryKey: ["memory", "document", ...placeKey(place)],
    queryFn: () => client.memoryDocument(place),
    enabled,
  })
}

export function useMemoryHistory(place: MemoryPlace) {
  const client = useClient()
  return useQuery({
    queryKey: ["memory", "history", ...placeKey(place)],
    queryFn: () => client.memoryHistory(place),
  })
}

/** A version's text and the one before it. Only fetched once `enabled` (its row is open). */
export function useMemoryVersion(place: MemoryPlace, version: number, enabled: boolean) {
  const client = useClient()
  return useQuery({
    queryKey: ["memory", "version", ...placeKey(place), String(version)],
    queryFn: () => client.memoryVersion(place, version),
    enabled,
  })
}

/** Refreshes everything memory when an agent might have changed it, or after a reconnect. */
export function useMemoryLive() {
  const live = useLive()
  const queryClient = useQueryClient()

  useEffect(() => {
    function refresh() {
      queryClient.invalidateQueries({ queryKey: ["memory"] })
    }

    const stopListening = live.subscribe((event) => {
      // A tool's result: maybe the memory tool's. A run ending: whatever it wrote is saved.
      if (event.type === "message.completed" && event.message.role === "tool") {
        refresh()
      }
      if (event.type === "run.finished") {
        refresh()
      }
    })
    const stopReconnecting = live.onConnect(refresh)

    return () => {
      stopListening()
      stopReconnecting()
    }
  }, [live, queryClient])
}
