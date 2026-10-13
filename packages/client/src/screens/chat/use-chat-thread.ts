/**
 * One chat as the thread shows it, kept up to date by the live stream.
 *
 *   const chat = useChatThread(chatId)
 *   <AgentThread messages={chat.messages} onSend={chat.send} onStop={chat.stop} />
 *
 * Opening the chat (and after every reconnect):
 *   1. load the saved messages and the runs still going
 *   2. catch up on replies still being written (live.liveSoFar)
 *   3. apply the saved events that arrived during 1
 *   4. from then on, apply each event as it arrives
 *
 * What each event does to the thread (Opaline's AG-UI adapter does the drawing):
 *
 *   message.completed     applyMessage   your message, or a finished block of the reply
 *   run.queued            your message waits (dimmed) behind the reply before it
 *   run.started           RUN_STARTED    the reply's turn opens
 *   run.finished          RUN_FINISHED, or RUN_ERROR with the reason
 *   AG-UI live events     apply          the reply being written, block by block
 *
 * Every step finds its place by id, so applying something twice changes nothing.
 *
 * Uses:    lib/live.tsx, lib/client.ts, @opaline/ui/thread (useAGUIThread)
 * Used by: screens/chat/ChatPage.tsx
 * Built:   3.6
 */
import type { RunInfo, SavedEvent, StreamEvent } from "@app/protocol"
import { type ThreadMessage, useAGUIThread } from "@opaline/ui/thread"
import { useEffect, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { useLive } from "../../lib/live.tsx"

export function useChatThread(chatId: string) {
  const client = useClient()
  const live = useLive()
  const { messages, apply, applyMessage, load, setMessages } = useAGUIThread()
  /** The run answering right now, for Stop. */
  const [runningRunId, setRunningRunId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let closed = false
    let loading = true
    let loads = 0
    /** Saved events that arrive while the chat loads, applied after it. */
    let arrivedWhileLoading: SavedEvent[] = []
    /** Your message in each run, by run id: it's dimmed while its run waits. */
    const userMessageOf = new Map<string, string>()

    function markWaiting(runId: string, waiting: boolean) {
      const messageId = userMessageOf.get(runId)
      if (messageId === undefined) {
        return
      }
      setMessages((current) => setPending(current, messageId, waiting))
    }

    function started(run: RunInfo) {
      markWaiting(run.id, false)
      setRunningRunId(run.id)
      apply({ type: "RUN_STARTED", runId: run.id, timestamp: run.startedAt ?? undefined }, run.id)
    }

    function finished(run: RunInfo) {
      markWaiting(run.id, false)
      setRunningRunId((current) => (current === run.id ? null : current))

      // Cancelled before it started: there's no reply to close.
      if (run.startedAt === null) {
        return
      }
      if (run.status === "failed") {
        apply({ type: "RUN_ERROR", message: run.error ?? "Something went wrong." }, run.id)
      } else {
        apply({ type: "RUN_FINISHED", runId: run.id, timestamp: run.finishedAt ?? undefined }, run.id)
      }
    }

    function handle(event: StreamEvent) {
      switch (event.type) {
        case "message.completed":
          if (event.message.role === "user") {
            userMessageOf.set(event.runId, event.message.id)
          }
          applyMessage(event.message, event.runId)
          return
        case "run.queued":
          markWaiting(event.run.id, true)
          return
        case "run.started":
          started(event.run)
          return
        case "run.finished":
          finished(event.run)
          return
        default:
          apply(event, event.runId)
      }
    }

    async function loadChat() {
      loads += 1
      const thisLoad = loads
      loading = true
      arrivedWhileLoading = []

      let history: Awaited<ReturnType<typeof client.chatMessages>>
      let activeRuns: RunInfo[]
      try {
        history = await client.chatMessages(chatId)
        activeRuns = await client.activeRuns()
      } catch (loadError) {
        if (!closed) {
          setError(messageOf(loadError))
        }
        return
      }
      // Closed, or a newer load (a reconnect) started meanwhile: that one wins.
      if (closed || thisLoad !== loads) {
        return
      }

      load(history)
      setRunningRunId(null)
      for (const message of history) {
        const runId = runIdOf(message.metadata)
        if (message.role === "user" && runId !== undefined) {
          userMessageOf.set(runId, message.id)
        }
      }

      for (const run of activeRuns) {
        if (run.chatId !== chatId) {
          continue
        }
        if (run.status === "queued") {
          markWaiting(run.id, true)
        } else {
          started(run)
        }
      }

      for (const event of live.liveSoFar(chatId)) {
        handle(event)
      }
      for (const event of arrivedWhileLoading) {
        handle(event)
      }
      loading = false
    }

    const stopListening = live.subscribe((event) => {
      if (event.chatId !== chatId) {
        return
      }
      if (!loading) {
        handle(event)
        return
      }
      // Live events are kept by the stream and caught up with liveSoFar.
      if ("id" in event) {
        arrivedWhileLoading.push(event)
      }
    })
    const stopOnConnect = live.onConnect(() => {
      loadChat()
    })

    setMessages([])
    setError(null)
    loadChat()

    return () => {
      closed = true
      stopListening()
      stopOnConnect()
    }
  }, [chatId, client, live, apply, applyMessage, load, setMessages])

  async function send(text: string) {
    setError(null)
    try {
      await client.sendMessage(chatId, text, crypto.randomUUID())
    } catch (sendError) {
      setError(messageOf(sendError))
    }
  }

  async function stop() {
    if (runningRunId === null) {
      return
    }
    try {
      await client.cancelRun(runningRunId)
    } catch (stopError) {
      setError(messageOf(stopError))
    }
  }

  // Working: a reply is being written now (the live browser shows while it is).
  return { messages, send, stop, error, working: runningRunId !== null }
}

function setPending(messages: ThreadMessage[], messageId: string, pending: boolean): ThreadMessage[] {
  const next: ThreadMessage[] = []
  for (const message of messages) {
    if (message.id === messageId && message.role === "user") {
      next.push({ ...message, pending })
    } else {
      next.push(message)
    }
  }
  return next
}

function runIdOf(metadata: unknown): string | undefined {
  if (typeof metadata !== "object" || metadata === null) {
    return undefined
  }
  const runId = (metadata as { runId?: unknown }).runId
  if (typeof runId === "string") {
    return runId
  }
  return undefined
}

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}
