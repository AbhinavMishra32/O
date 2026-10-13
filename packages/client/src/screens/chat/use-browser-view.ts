/**
 * An agent's browser, live, while it's working (5.7).
 *
 *   const frame = useBrowserView(agentId, working)     null until there's something to show
 *
 * While `watching`, it keeps a stream open to the agent's browser and gives
 * back the newest frame. If there's nothing to watch yet (the cloud computer
 * is still starting, or off) or the line drops, it looks again every 2 s.
 * When `watching` turns false it closes the stream, which stops the
 * screencast on the computer, and the frame goes back to null.
 *
 * Uses:    lib/client.ts (watchBrowser), lib/live.tsx (readMessages), @app/protocol (BrowserFrame)
 * Used by: screens/chat/ChatPage.tsx
 * Built:   5.7
 */
import type { BrowserFrame } from "@app/protocol"
import { useEffect, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { readMessages } from "../../lib/live.tsx"

const RETRY_MS = 2_000

export function useBrowserView(agentId: string, watching: boolean): BrowserFrame | null {
  const client = useClient()
  const [frame, setFrame] = useState<BrowserFrame | null>(null)

  useEffect(() => {
    if (!watching) {
      setFrame(null)
      return
    }

    const stop = new AbortController()

    async function watchUntilStopped() {
      while (!stop.signal.aborted) {
        try {
          const response = await client.watchBrowser(agentId, stop.signal)
          await readMessages(response, (_id, data) => {
            setFrame(JSON.parse(data))
          })
        } catch {
          // Nothing to watch yet (409), the line dropped, or we stopped: look again soon.
        }
        await wait(RETRY_MS)
      }
    }

    void watchUntilStopped()
    return () => stop.abort()
  }, [client, agentId, watching])

  return frame
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
