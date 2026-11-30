/**
 * A chat's browser, live (5.7): its tabs, and a picture of each, as the
 * agent works.
 *
 *   const view = useBrowserView(chatId, working)
 *   view.tabs      the chat's tabs; view.current the id of the one the agent is on
 *   view.frames    each tab's newest picture, by its id (live for the current tab)
 *   view.live      a stream is open now (the agent is working, or you have the browser)
 *   view.pointer   the agent's latest pointer move, click or keys ({ seq, event }: seq tells two alike apart),
 *                  for a cursor drawn over the picture (AgentCursor.tsx); null until there's one
 *
 * While `watching`, it keeps a stream open to the chat's browser, and says
 * which frame it got as each one comes, so the next is sent: a slow line gets
 * fewer frames, never old ones (server routes/browser.ts). If there's
 * nothing to watch yet (the computer is still starting, or off) or the
 * line drops, it looks again every half second. When `watching` turns false it closes
 * the stream, which stops the screencast on the computer; the last frame and
 * tabs stay, so the panel still shows where the agent ended up. A tab that
 * closes takes its picture with it.
 *
 * When the agent isn't working it looks once: for how the page ended up, or,
 * opening a chat whose agent waits for you to sign in, where its browser is.
 *
 * Events are played in order, at a pace a person can follow (view-player.ts).
 *
 * Uses:    lib/client.ts (watchBrowser), lib/live.tsx (readMessages), view-player.ts, @app/protocol (BrowserViewEvent)
 * Used by: screens/chat/ChatPage.tsx
 * Built:   5.7
 */
import type { BrowserFrame, BrowserPointer, BrowserTab, BrowserViewEvent } from "@app/protocol"
import { useEffect, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { readMessages } from "../../lib/live.tsx"
import { ViewPlayer } from "./view-player.ts"

/** Short: the browser starts in about a second, and its first moves are worth seeing. */
const RETRY_MS = 500
/** How long the one look at an idle browser waits for its picture. */
const LOOK_MS = 5_000

export interface BrowserView {
  tabs: BrowserTab[]
  /** The id of the tab the agent is on; null when there's none. */
  current: string | null
  /** Each tab's newest picture, by its id. */
  frames: Record<string, BrowserFrame>
  live: boolean
  pointer: { seq: number; event: BrowserPointer } | null
}

export function useBrowserView(chatId: string, watching: boolean): BrowserView {
  const client = useClient()
  const [frames, setFrames] = useState<Record<string, BrowserFrame>>({})
  const [tabs, setTabs] = useState<{ tabs: BrowserTab[]; current: string | null }>({
    tabs: [],
    current: null,
  })
  const [live, setLive] = useState(false)
  const [pointer, setPointer] = useState<BrowserView["pointer"]>(null)
  const [player] = useState(
    () =>
      new ViewPlayer((event) => {
        if (event.type === "tabs") {
          setTabs({ tabs: event.tabs, current: event.current })
          setFrames((old) => onlyOpenTabs(old, event.tabs))
        } else if (event.type === "pointer") {
          setPointer((old) => ({ seq: (old?.seq ?? 0) + 1, event }))
        } else {
          setFrames((old) => ({ ...old, [event.tab]: event }))
        }
      }),
  )
  useEffect(() => () => player.stop(), [player])

  useEffect(() => {
    const stop = new AbortController()

    /** Reads the stream until it ends or is stopped. */
    async function watch(onPicture?: () => void) {
      const viewer = viewerId()
      const response = await client.watchBrowser(chatId, viewer, stop.signal)
      setLive(watching)
      let current: string | null = null
      await readMessages(response, (id, data) => {
        if (stop.signal.aborted) {
          return
        }
        const event = JSON.parse(data) as BrowserViewEvent
        player.add(event)
        if (event.type === "tabs") {
          current = event.current
        } else if (event.type === "frame") {
          if (id !== null) {
            client.browserSeen(viewer, Number(id)).catch(() => {})
          }
          if (event.tab === current) {
            onPicture?.()
          }
        }
      })
    }

    async function watchUntilStopped() {
      while (!stop.signal.aborted) {
        try {
          await watch()
        } catch {
          // Nothing to watch yet (409), the line dropped, or we stopped: look again soon.
        }
        if (stop.signal.aborted) {
          return
        }
        setLive(false)
        await wait(RETRY_MS)
      }
    }

    async function lookOnce() {
      const timer = setTimeout(() => stop.abort(), LOOK_MS)
      try {
        await watch(() => stop.abort())
      } catch {
        // It's off, or we have its picture: either way, that's all.
      } finally {
        clearTimeout(timer)
      }
    }

    if (watching) {
      void watchUntilStopped()
    } else {
      setLive(false)
      void lookOnce()
    }
    return () => stop.abort()
  }, [client, chatId, watching, player])

  return { tabs: tabs.tabs, current: tabs.current, frames, live, pointer }
}

/** The pictures of the tabs that are still open. */
function onlyOpenTabs(
  frames: Record<string, BrowserFrame>,
  open: BrowserTab[],
): Record<string, BrowserFrame> {
  const kept: Record<string, BrowserFrame> = {}
  for (const tab of open) {
    const frame = frames[tab.id]
    if (frame !== undefined) {
      kept[tab.id] = frame
    }
  }
  return kept
}

/** A random id for one stream (getRandomValues works on any page, randomUUID only on https). */
function viewerId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
