/**
 * The live stream: one connection per device to GET /api/stream, shared by
 * every screen.
 *
 *   const live = useLive()
 *   live.subscribe((event) => …)    every event, as it arrives
 *   live.onConnect(() => …)         after each (re)connect: reload what you show
 *   live.liveSoFar(chatId)          the replies still being written, from their START
 *
 * Why liveSoFar: a chat opened in the middle of a reply has missed the
 * reply's beginning. The stream keeps every run's live events until the run
 * ends, the same way the server does, so a screen can catch up.
 *
 * When the connection drops it reconnects (1s, 2s, 4s … up to 30s) and sends
 * Last-Event-ID, so the server sends the saved events this device missed.
 * A connection can also die without saying so (the laptop slept, the network
 * changed). The server sends a keep-alive comment every 20 seconds, so when
 * nothing at all has come for a while, it counts as dropped.
 * After a reconnect the server sends the replies in progress again from their
 * START, so the kept live events are cleared first.
 *
 * Uses:    lib/client.ts (openStream), @app/protocol (StreamEvent)
 * Used by: App.tsx (LiveProvider), screens/chat/use-chat-thread.ts
 * Built:   3.6
 */
import { type LiveEvent, STEER_CUT_EVENT, type StreamEvent } from "@app/protocol"
import { useQueryClient } from "@tanstack/react-query"
import { createContext, type ReactNode, useContext, useEffect, useState } from "react"
import { type ApiClient, ApiError } from "./client.ts"
import { useClient } from "./context.tsx"

type Listener = (event: StreamEvent) => void

const FIRST_RETRY_MS = 1_000
const LAST_RETRY_MS = 30_000
/** Two keep-alives missed, and a little more. */
const SILENT_FOR_MS = 45_000

export class LiveStream {
  private client: ApiClient
  private listeners = new Set<Listener>()
  private connectListeners = new Set<() => void>()

  /** The live events of each run still going, by run id. */
  private runsInProgress = new Map<string, LiveEvent[]>()

  /** The id of the last saved event received, sent back on reconnect. */
  private lastEventId: string | null = null

  constructor(client: ApiClient) {
    this.client = client
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  onConnect(listener: () => void): () => void {
    this.connectListeners.add(listener)
    return () => {
      this.connectListeners.delete(listener)
    }
  }

  /** The live events of this chat's replies still being written. */
  liveSoFar(chatId: string): LiveEvent[] {
    const events: LiveEvent[] = []
    for (const runEvents of this.runsInProgress.values()) {
      for (const event of runEvents) {
        if (event.chatId === chatId) {
          events.push(event)
        }
      }
    }
    return events
  }

  /** Stays connected until `signal` is aborted, reconnecting when the connection drops. */
  async follow(signal: AbortSignal): Promise<void> {
    let retryMs = FIRST_RETRY_MS

    while (!signal.aborted) {
      const silent = new AbortController()
      let silence = setTimeout(() => silent.abort(), SILENT_FOR_MS)
      const heard = () => {
        clearTimeout(silence)
        silence = setTimeout(() => silent.abort(), SILENT_FOR_MS)
      }

      try {
        const connection = AbortSignal.any([signal, silent.signal])
        const response = await this.client.openStream(this.lastEventId, connection)
        retryMs = FIRST_RETRY_MS
        this.connected()
        await readMessages(response, (id, data) => this.receive(id, data), heard)
      } catch (error) {
        // Signed out: there's nothing to follow.
        if (error instanceof ApiError && error.status === 401) {
          return
        }
      } finally {
        clearTimeout(silence)
      }

      if (signal.aborted) {
        return
      }
      await wait(retryMs)
      retryMs = Math.min(retryMs * 2, LAST_RETRY_MS)
    }
  }

  private connected(): void {
    // The server sends the replies in progress again, from their START.
    this.runsInProgress.clear()
    for (const listener of this.connectListeners) {
      listener()
    }
  }

  private receive(id: string | null, data: string): void {
    if (id !== null) {
      this.lastEventId = id
    }
    const event = JSON.parse(data) as StreamEvent
    this.keep(event)

    for (const listener of this.listeners) {
      listener(event)
    }
  }

  /** Keeps live events while their block is being written; forgets them once it's saved or the run ends. */
  private keep(event: StreamEvent): void {
    if (event.type === "run.finished") {
      this.runsInProgress.delete(event.run.id)
      return
    }

    if (event.type === "message.completed") {
      const runEvents = this.runsInProgress.get(event.runId)
      if (runEvents) {
        const savedId = event.message.id
        const stillOpen = runEvents.filter((item) => !("messageId" in item) || item.messageId !== savedId)
        this.runsInProgress.set(event.runId, stillOpen)
      }
      return
    }

    if (event.type === "run.queued" || event.type === "run.started" || event.type === "chat.queue") {
      return
    }

    let runEvents = this.runsInProgress.get(event.runId)
    if (!runEvents) {
      runEvents = []
      this.runsInProgress.set(event.runId, runEvents)
    }

    // You steered: what was still being written never gets saved.
    if (event.type === "CUSTOM" && event.name === STEER_CUT_EVENT) {
      const cut = new Set(event.value.ids)
      this.runsInProgress.set(
        event.runId,
        runEvents.filter((item) => !cut.has(blockOf(item))),
      )
      return
    }
    runEvents.push(event)
  }
}

/** The message or tool call a live event writes to, by id. */
function blockOf(event: LiveEvent): string {
  if ("messageId" in event && typeof event.messageId === "string") {
    return event.messageId
  }
  if ("toolCallId" in event && typeof event.toolCallId === "string") {
    return event.toolCallId
  }
  if (event.type === "CUSTOM" && "toolCallId" in event.value) {
    return event.value.toolCallId
  }
  return ""
}

/**
 * Reads Server-Sent Events off the response until it ends. Each message is
 * lines of `id: …` and `data: …`, ended by a blank line; lines starting with
 * `:` are keep-alive comments. `onBytes` hears those too.
 */
export async function readMessages(
  response: Response,
  onMessage: (id: string | null, data: string) => void,
  onBytes?: () => void,
): Promise<void> {
  if (!response.body) {
    return
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""

  while (true) {
    const { value, done } = await reader.read()
    if (done) {
      return
    }
    onBytes?.()
    buffer += value

    let end = buffer.indexOf("\n\n")
    while (end !== -1) {
      const message = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)

      let id: string | null = null
      const dataLines: string[] = []
      for (const line of message.split("\n")) {
        if (line.startsWith("id:")) {
          id = line.slice(3).trim()
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart())
        }
      }
      if (dataLines.length > 0) {
        onMessage(id, dataLines.join("\n"))
      }

      end = buffer.indexOf("\n\n")
    }
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/* ---- React ---- */

const LiveContext = createContext<LiveStream | null>(null)

/**
 * Connects while signed in. Also keeps lists fresh: a run starting or ending
 * refreshes "Working…", a message moves its chat to the top.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const [live] = useState(() => new LiveStream(client))

  useEffect(() => {
    const stopListening = live.subscribe((event) => {
      if (event.type === "run.queued") {
        queryClient.invalidateQueries({ queryKey: ["agents", event.run.agentId, "chats"] })
      }
      if (event.type === "run.queued" || event.type === "run.started" || event.type === "run.finished") {
        queryClient.invalidateQueries({ queryKey: ["runs", "active"] })
      }
    })
    const stopOnConnect = live.onConnect(() => {
      queryClient.invalidateQueries({ queryKey: ["runs", "active"] })
      // The server may have restarted with newer models.
      queryClient.invalidateQueries({ queryKey: ["models"] })
    })

    const connection = new AbortController()
    live.follow(connection.signal)

    return () => {
      connection.abort()
      stopListening()
      stopOnConnect()
    }
  }, [live, queryClient])

  return <LiveContext.Provider value={live}>{children}</LiveContext.Provider>
}

export function useLive(): LiveStream {
  const live = useContext(LiveContext)
  if (!live) {
    throw new Error("useLive must be used inside <LiveProvider>")
  }
  return live
}
