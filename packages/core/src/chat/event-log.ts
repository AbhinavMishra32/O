/**
 * The event log: the record of every chat, and the live push to the apps.
 *
 * Two jobs, one class, because they must happen in this order:
 *
 *   save(...)   1. write the event to the `event` table (it gets the next id)
 *               2. then push it to that user's open streams
 *
 *   live(...)   push an AG-UI streaming event (a reply being written) without
 *               saving it. While the run is going, its events are kept in
 *               memory, so a device that connects mid-reply can catch up.
 *               Once a message is saved (message.completed), its live events
 *               are dropped: the saved message replaces them. Text and
 *               thinking deltas name their message; a tool call's events
 *               name the call, which the saved message lists in toolCalls.
 *
 * A device follows its user's events with follow(lastId): first the saved
 * events it missed, then the replies still being written, then everything new.
 *
 * Every listener belongs to one user and only ever hears that user's events.
 * Listeners and live events live in this process's memory; when runners move
 * to their own processes (Phase 9), the push goes through Redis instead.
 *
 * Uses:    @app/protocol (SavedEvent, LiveEvent, StreamEvent, Message), db `event` table
 * Used by: chat/chat-service.ts (messages), chat/run-service.ts (run events),
 *          chat/runner.ts (reply events), server routes/stream.ts (follow)
 * Built:   save, after, messages in 3.3 · the live half in 3.4
 */
import { EventType } from "@ag-ui/core"
import type { DB, Tx } from "@app/db"
import { schema, storable } from "@app/db"
import {
  type ChatQueueEvent,
  type LiveEvent,
  type LiveEventData,
  type Message,
  type SavedEvent,
  type SavedEventData,
  STEER_CUT_EVENT,
  type StreamEvent,
} from "@app/protocol"
import { and, asc, eq, gt, lte, sql } from "drizzle-orm"

export type StreamListener = (event: StreamEvent) => void

/** The live events of one run that's still going. */
interface RunInProgress {
  userId: string
  events: LiveEvent[]
}

const table = schema.event

export class EventLog {
  private db: DB

  /** Who's listening, per user: one listener per open stream (device). */
  private listeners = new Map<string, Set<StreamListener>>()

  /** The live events of each run still going, by run id. */
  private runsInProgress = new Map<string, RunInProgress>()

  constructor(db: DB) {
    this.db = db
  }

  /** Stores the event, then pushes it to the user's streams. */
  async save(userId: string, chatId: string, runId: string, data: SavedEventData): Promise<SavedEvent> {
    const event = await this.store(userId, chatId, runId, data)
    this.publish(userId, event)
    return event
  }

  /**
   * Only stores the event. For writes inside a database transaction: the
   * caller pushes the events with publish() once the transaction is
   * committed, so nobody hears about something that was then rolled back.
   */
  async store(
    userId: string,
    chatId: string,
    runId: string,
    data: SavedEventData,
    tx: DB | Tx = this.db,
  ): Promise<SavedEvent> {
    const rows = await tx
      .insert(table)
      .values({ userId, chatId, runId, type: data.type, data: storable(data) })
      .returning()
    const row = rows[0]
    if (row === undefined) {
      throw new Error("The event wasn't saved.")
    }
    return toSavedEvent(row)
  }

  /** Pushes a saved event to the user's streams. */
  publish(userId: string, event: SavedEvent): void {
    // A saved message replaces the live events that wrote it.
    if (event.type === "message.completed") {
      this.forgetLiveEventsOf(event.runId, event.message)
    }
    this.push(userId, event)
  }

  /** The user's saved events with an id above `lastId`, oldest first. */
  async after(userId: string, lastId: number): Promise<SavedEvent[]> {
    const rows = await this.db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), gt(table.id, lastId)))
      .orderBy(asc(table.id))

    const events: SavedEvent[] = []
    for (const row of rows) {
      events.push(toSavedEvent(row))
    }
    return events
  }

  /**
   * The chat's messages, read from its message.completed events, **run by
   * run**: each run's messages together (your message, then the agent's
   * reply), runs in the order they were queued.
   *
   * Not simply in the order they were saved: a message sent while the agent
   * is still answering is saved at once, before that answer. Run ids are
   * UUIDv7, which sort by creation time, so ordering by run id gives the
   * order the runs were queued in.
   *
   * With `upToRunId`, only the messages of that run and the runs before it:
   * the history a run answers from, without messages still waiting after it.
   */
  async messages(chatId: string, upToRunId?: string): Promise<Message[]> {
    const conditions = [eq(table.chatId, chatId), eq(table.type, "message.completed")]
    if (upToRunId !== undefined) {
      conditions.push(lte(table.runId, upToRunId))
    }

    const rows = await this.db
      .select()
      .from(table)
      .where(and(...conditions))
      .orderBy(asc(table.runId), asc(table.id))

    const messages: Message[] = []
    for (const row of rows) {
      if (row.data.type === "message.completed") {
        // Which run it belongs to, so the apps can group a reply's messages
        // into one turn. Added to what the message already carries (a tool
        // call's words), not instead of it.
        const message = row.data.message
        const metadata = { ...message.metadata, runId: row.runId }
        messages.push({ ...message, metadata })
      }
    }
    return messages
  }

  /** Pushes an AG-UI streaming event to the user's streams, and keeps it while the run goes on. */
  live(userId: string, chatId: string, runId: string, data: LiveEventData): void {
    const event: LiveEvent = { ...data, chatId, runId }

    let run = this.runsInProgress.get(runId)
    if (!run) {
      run = { userId, events: [] }
      this.runsInProgress.set(runId, run)
    }
    if (event.type === EventType.CUSTOM && event.name === STEER_CUT_EVENT) {
      // What the cut reply was still writing is gone, for devices that connect later too.
      const cut = new Set(event.value.ids)
      run.events = run.events.filter((kept) => !cut.has(blockIdOf(kept)))
    } else {
      if (event.type === EventType.CUSTOM && (event.name === "tool.output" || event.name === "tool.shown")) {
        // An output is the whole text so far, and a thing shown is the whole of that thing: each replaces the one before.
        const same = liveKeyOf(event)
        run.events = run.events.filter((kept) => liveKeyOf(kept) !== same)
      }
      run.events.push(event)
    }

    this.push(userId, event)
  }

  /** Tells the user's apps what's waiting for the agent in a chat. Not saved. */
  queueChanged(userId: string, event: ChatQueueEvent): void {
    this.push(userId, event)
  }

  /** The run a message was saved in, by the id the app gave it. Null if it isn't in the chat. */
  async runOfClientMessage(chatId: string, clientMessageId: string): Promise<string | null> {
    const rows = await this.db
      .select({ runId: table.runId })
      .from(table)
      .where(
        and(
          eq(table.chatId, chatId),
          eq(table.type, "message.completed"),
          sql`${table.data}->'message'->'metadata'->>'clientMessageId' = ${clientMessageId}`,
        ),
      )
      .limit(1)
    return rows[0]?.runId ?? null
  }

  /** Forgets a finished run's live events. */
  endLive(runId: string): void {
    this.runsInProgress.delete(runId)
  }

  /** The live events of the user's replies still being written, oldest first. */
  liveSoFar(userId: string): LiveEvent[] {
    const events: LiveEvent[] = []
    for (const run of this.runsInProgress.values()) {
      if (run.userId === userId) {
        events.push(...run.events)
      }
    }
    return events
  }

  /** Calls `listener` for each of the user's events from now on. Returns "stop listening". */
  subscribe(userId: string, listener: StreamListener): () => void {
    let userListeners = this.listeners.get(userId)
    if (!userListeners) {
      userListeners = new Set()
      this.listeners.set(userId, userListeners)
    }
    userListeners.add(listener)

    return () => {
      userListeners.delete(listener)
      if (userListeners.size === 0) {
        this.listeners.delete(userId)
      }
    }
  }

  /**
   * One device following the user's events, until `signal` is aborted (the
   * connection closed):
   *
   *   1. the saved events after `lastId` (what it missed). `null` on a first
   *      connect: the app loads each chat's history itself, so nothing old
   *   2. the live events of replies still being written (from their START)
   *   3. every new event, as it happens
   *
   * It starts listening *before* reading 1, so nothing is missed while the
   * database answers; what was heard meanwhile is then sent once, not twice.
   */
  async *follow(userId: string, lastId: number | null, signal: AbortSignal): AsyncIterable<StreamEvent> {
    const waiting: StreamEvent[] = []
    let wakeUp: (() => void) | null = null

    const stopListening = this.subscribe(userId, (event) => {
      waiting.push(event)
      if (wakeUp) {
        wakeUp()
      }
    })
    const onClose = () => {
      if (wakeUp) {
        wakeUp()
      }
    }
    signal.addEventListener("abort", onClose)

    try {
      let missed: SavedEvent[] = []
      if (lastId !== null) {
        missed = await this.after(userId, lastId)
      }

      // From here to the first yield is one synchronous step. Live events heard
      // so far are in liveSoFar already (or were replaced by a saved message).
      const sent = new Set(missed.map((event) => event.id))
      const heard = waiting.splice(0).filter((event) => !isLive(event))
      const catchUp: StreamEvent[] = [...missed]
      for (const event of heard) {
        if (!("id" in event && sent.has(event.id))) {
          catchUp.push(event)
        }
      }
      catchUp.push(...this.liveSoFar(userId))

      for (const event of catchUp) {
        yield event
      }

      while (!signal.aborted) {
        const next = waiting.shift()
        if (next) {
          yield next
          continue
        }
        // Nothing to send: sleep until an event arrives or the connection closes.
        await new Promise<void>((resolve) => {
          wakeUp = resolve
        })
        wakeUp = null
      }
    } finally {
      stopListening()
      signal.removeEventListener("abort", onClose)
    }
  }

  /** Sends an event to each of the user's listeners. One broken listener doesn't stop the rest. */
  private push(userId: string, event: StreamEvent): void {
    const userListeners = this.listeners.get(userId)
    if (!userListeners) {
      return
    }
    for (const listener of userListeners) {
      try {
        listener(event)
      } catch {
        // That device's stream is broken; it unsubscribes when it closes.
      }
    }
  }

  /** Drops the live events of one message of a run, once the message is saved. */
  private forgetLiveEventsOf(runId: string, message: Message): void {
    const run = this.runsInProgress.get(runId)
    if (!run) {
      return
    }

    // A saved tool call replaces the TOOL_CALL_* events that streamed it,
    // and its words (CUSTOM tool.activity), which it now carries itself.
    // A saved result replaces the output its tool streamed (CUSTOM tool.output).
    const toolCallIds = new Set<string>()
    if (message.role === "assistant") {
      for (const toolCall of message.toolCalls ?? []) {
        toolCallIds.add(toolCall.id)
      }
    }
    if (message.role === "tool") {
      toolCallIds.add(message.toolCallId)
    }

    const kept: LiveEvent[] = []
    for (const event of run.events) {
      if ("messageId" in event && event.messageId === message.id) {
        continue
      }
      if (toolCallIds.has(blockIdOf(event))) {
        continue
      }
      kept.push(event)
    }
    run.events = kept
  }
}

/** What a running tool's output, or a thing it shows, is a newer version of. Null for any other event. */
function liveKeyOf(event: LiveEvent): string | null {
  if (event.type !== EventType.CUSTOM) return null
  if (event.name === "tool.output") return `output ${event.value.toolCallId}`
  if (event.name === "tool.shown") {
    return `shown ${event.value.toolCallId} ${Object.keys(event.value.shown).join()}`
  }
  return null
}

/** A row as the apps receive it: the event, plus where it belongs and its id. */
function toSavedEvent(row: typeof table.$inferSelect): SavedEvent {
  return {
    ...row.data,
    id: row.id,
    chatId: row.chatId,
    runId: row.runId,
    createdAt: row.createdAt.getTime(),
  }
}

/** Live events are the ones that are never saved: they have a run, and no id. */
function isLive(event: StreamEvent): event is LiveEvent {
  return "runId" in event && !("id" in event)
}

/** The message or tool call a live event belongs to. */
function blockIdOf(event: LiveEvent): string {
  if (event.type === EventType.CUSTOM) {
    return "toolCallId" in event.value ? event.value.toolCallId : ""
  }
  return "toolCallId" in event ? event.toolCallId : event.messageId
}
