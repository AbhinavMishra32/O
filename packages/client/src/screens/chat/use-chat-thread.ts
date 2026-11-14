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
 *   run.finished          RUN_FINISHED, or RUN_ERROR with the reason. Cut off by a restart or a
 *                         busy model, it goes on by itself: a quiet note, not an error
 *   chat.queue            what you wrote while the agent works, waiting for it (`queued`)
 *   steer.cut             the reply you cut short loses what it was still writing
 *   AG-UI live events     apply          the reply being written, block by block
 *
 * Every step finds its place by id, so applying something twice changes nothing.
 *
 * Uses:    lib/live.tsx, lib/client.ts, @app/ui/thread (useAGUIThread)
 * Used by: screens/chat/ChatPage.tsx
 * Built:   3.6 · waiting messages and steering 5.10
 */
import type { QueuedDelivery, QueuedMessageInfo, RunInfo, SavedEvent, StreamEvent } from "@app/protocol"
import { type ThreadMessage, useAGUIThread } from "@app/ui/thread"
import { useEffect, useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { useLive } from "../../lib/live.tsx"

export function useChatThread(chatId: string) {
  const client = useClient()
  const live = useLive()
  const { messages, apply, applyMessage, load, setMessages } = useAGUIThread()
  /** The run answering right now, for Stop. */
  const [runningRunId, setRunningRunId] = useState<string | null>(null)
  /** Your messages the agent hasn't read yet. */
  const [queued, setQueued] = useState<QueuedMessageInfo[]>([])
  /** Why the last reply was cut off, until it goes on. */
  const [cutOff, setCutOff] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let closed = false
    let loading = true
    let loads = 0
    /** Saved events that arrive while the chat loads, applied after it. */
    let arrivedWhileLoading: SavedEvent[] = []
    /** Your message in each run, by run id: it's dimmed while its run waits. */
    const userMessageOf = new Map<string, string>()
    let running: RunInfo | null = null
    /** The queue changed while the chat loaded: that's newer than what was loaded. */
    let queueArrived = false

    function markWaiting(runId: string, waiting: boolean) {
      const messageId = userMessageOf.get(runId)
      if (messageId === undefined) {
        return
      }
      setMessages((current) => setPending(current, messageId, waiting))
    }

    function started(run: RunInfo) {
      markWaiting(run.id, false)
      running = run
      setRunningRunId(run.id)
      setCutOff(null)
      apply({ type: "RUN_STARTED", runId: run.id, timestamp: run.startedAt ?? undefined }, run.id)
    }

    function finished(run: RunInfo) {
      markWaiting(run.id, false)
      if (running?.id === run.id) {
        running = null
      }
      setRunningRunId((current) => (current === run.id ? null : current))

      // Cancelled before it started: there's no reply to close.
      if (run.startedAt === null) {
        return
      }
      if (run.stopReason === "interrupted") {
        setCutOff(run.error)
      }
      if (run.status === "failed" && run.stopReason !== "interrupted") {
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
          // You steered: the reply goes on below your message.
          if (event.message.role === "user" && running?.id === event.runId) {
            apply({ type: "RUN_STARTED", runId: event.runId }, event.runId)
          }
          return
        case "chat.queue":
          queueArrived = true
          setQueued(event.queued)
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
      queueArrived = false

      let history: Awaited<ReturnType<typeof client.chatMessages>>
      let activeRuns: RunInfo[]
      let waiting: QueuedMessageInfo[]
      try {
        history = await client.chatMessages(chatId)
        activeRuns = await client.activeRuns()
        waiting = await client.queuedMessages(chatId)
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
      running = null
      setRunningRunId(null)
      if (!queueArrived) {
        setQueued(waiting)
      }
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
      if (!loading || event.type === "chat.queue") {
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
    setQueued([])
    setCutOff(null)
    setError(null)
    loadChat()

    return () => {
      closed = true
      stopListening()
      stopOnConnect()
    }
  }, [chatId, client, live, apply, applyMessage, load, setMessages])

  /** Runs a request; a failure shows under the thread. Null when it failed. */
  async function attempt<T>(request: () => Promise<T>): Promise<T | null> {
    setError(null)
    try {
      return await request()
    } catch (requestError) {
      setError(messageOf(requestError))
      return null
    }
  }

  /** While the agent works: "steer" reaches it at its next step, "follow_up" after this reply. False if it wasn't sent. */
  async function send(text: string, delivery: QueuedDelivery): Promise<boolean> {
    const sent = await attempt(() => client.sendMessage(chatId, text, crypto.randomUUID(), delivery))
    return sent !== null
  }

  /** Stops the reply. Returns your messages it hadn't read, for the composer. */
  async function stop(): Promise<string[]> {
    if (runningRunId === null) {
      return []
    }
    const stopped = await attempt(() => client.cancelRun(runningRunId))
    return (stopped?.takenBack ?? []).map((message) => message.text)
  }

  /** A follow-up that shouldn't wait after all. */
  async function sendNow(messageId: string): Promise<void> {
    await attempt(() => client.changeQueuedMessage(chatId, messageId, { delivery: "steer" }))
  }

  /** Takes a waiting message back. False if the agent has read it already. */
  async function takeBack(messageId: string): Promise<boolean> {
    const done = await attempt(async () => {
      await client.takeBackMessage(chatId, messageId)
      return true
    })
    return done !== null
  }

  // Working: a reply is being written now (the live browser shows while it is).
  return { messages, queued, cutOff, error, working: runningRunId !== null, send, stop, sendNow, takeBack }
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
