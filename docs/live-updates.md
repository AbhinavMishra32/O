# How live updates work

How a word the model writes on the server shows up on your screen a few
milliseconds later, on every device you're signed in on, even one that
reconnects halfway through a reply.

Read it top to bottom. Each part explains one piece of code, in the order the
data travels through it. Line numbers point at the code as it is now.

- [1. The idea in one picture](#1-the-idea-in-one-picture)
- [2. SSE: what actually goes over the wire](#2-sse-what-actually-goes-over-the-wire)
- [3. Two kinds of events: saved and live](#3-two-kinds-of-events-saved-and-live)
- [4. One message, every event](#4-one-message-every-event)
- [5. Server: making events (pi → PiRuntime → Runner)](#5-server-making-events)
- [6. Server: the EventLog, the switchboard](#6-server-the-eventlog-the-switchboard)
- [7. Server: the stream route](#7-server-the-stream-route)
- [8. Client: reading the stream (LiveStream)](#8-client-reading-the-stream)
- [9. Client: one chat on screen (useChatThread)](#9-client-one-chat-on-screen)
- [10. Opaline: events become the thread](#10-opaline-events-become-the-thread)
- [11. The hard cases](#11-the-hard-cases)
- [12. Making any other UI live](#12-making-any-other-ui-live)
- [13. Watch it yourself](#13-watch-it-yourself)

---

## 1. The idea in one picture

```mermaid
flowchart LR
  subgraph Server
    pi["pi<br/>(talks to the model)"] --> PR["PiRuntime<br/>pi events → AG-UI events"]
    PR --> R["Runner"]
    R -- "live(): a word" --> EL["EventLog<br/>(switchboard)"]
    R -- "save(): a finished message,<br/>a run starting/ending" --> EL
    EL -- "save → INSERT" --> DB[("event table")]
    EL -- "push to every<br/>listener of this user" --> S1["GET /api/stream<br/>(laptop)"]
    EL --> S2["GET /api/stream<br/>(phone)"]
  end
  S1 -- "one long HTTP response,<br/>SSE text" --> L1["LiveStream<br/>(laptop app)"]
  S2 --> L2["LiveStream<br/>(phone app)"]
  L1 --> H["useChatThread"] --> A["Opaline AG-UI adapter"] --> T["&lt;AgentThread&gt;"]
```

In one sentence: **every device keeps one HTTP request open forever; the
server writes a line into it whenever anything happens; the app reads each
line and updates React state, and React redraws.**

Three ideas carry everything else:

1. **One connection per device**, not per chat. Every event for every chat of
   yours comes down the same pipe; each event says which chat and run it's for.
2. **Saved vs live.** Finished things (your message, a finished block of the
   reply, a run starting/ending) are written to the database *and* pushed.
   Words in progress are only pushed. The database is the truth; live events
   are a preview of what's about to be saved.
3. **Everything has an id**, so applying the same thing twice changes nothing.
   That makes catching up after a reconnect safe.

---

## 2. SSE: what actually goes over the wire

**Server-Sent Events (SSE)** is not a special protocol. It's a normal HTTP GET
whose response never ends. The server keeps writing text into it, in a tiny
format:

```
HTTP/1.1 200 OK
Content-Type: text/event-stream

id: 41
data: {"type":"message.completed","chatId":"c1","runId":"r1","message":{"id":"u1","role":"user","content":"hi"},...}

id: 42
data: {"type":"run.started","chatId":"c1","runId":"r1","run":{...}}

data: {"type":"TEXT_MESSAGE_START","messageId":"a1","role":"assistant","chatId":"c1","runId":"r1"}

data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"a1","delta":"Hel","chatId":"c1","runId":"r1"}

data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"a1","delta":"lo!","chatId":"c1","runId":"r1"}

: keep-alive

```

The rules:

- A **message** is a few lines, ended by an **empty line** (`\n\n`).
- `data:` is the content. Ours is always one JSON event.
- `id:` is optional. Only saved events have one (their row id in the `event`
  table). On reconnect the app sends the last one back as the
  `Last-Event-ID` header: "I last saw 42, send me what came after".
- A line starting with `:` is a comment. We send `: keep-alive` every 20
  seconds so proxies and load balancers don't close a quiet connection.

**Why SSE and not WebSockets?** Data only flows one way here: server → app.
The app talks to the server with ordinary requests (`POST /messages`,
`POST /cancel`). SSE is plain HTTP: it works through every proxy, uses the
same auth header as every other request, and needs no extra server. (Same
reason the OpenAI/Anthropic APIs stream with SSE.)

**Why not the browser's `EventSource`?** `EventSource` is the built-in SSE
reader, but it can't send an `Authorization` header, and we sign in with a
bearer token. So the client uses `fetch()` and parses the text itself. That's
the 40 lines of `readMessages` in [section 8](#8-client-reading-the-stream).

---

## 3. Two kinds of events: saved and live

Defined in [protocol/src/events.ts](../packages/protocol/src/events.ts). The
server, core and the client all import these same types.

| | Saved event | Live event |
|---|---|---|
| Types | `message.completed`, `run.queued`, `run.started`, `run.finished` | AG-UI's `TEXT_MESSAGE_START/CONTENT/END`, `REASONING_MESSAGE_START/CONTENT/END` |
| Stored? | Yes, a row in the `event` table first | No, only pushed |
| Has `id`? | Yes, a number that only goes up | No |
| After a reconnect | Missed ones are re-sent (`Last-Event-ID`) | Replies still in progress are re-sent **from their START** |
| Purpose | The record: what the chat *is* | The preview: a reply being typed |

Every event also carries `chatId` and `runId` (`EventPlace`, events.ts line 57),
so one pipe can carry all your chats.

**AG-UI** ([docs.ag-ui.com](https://docs.ag-ui.com)) is an open standard for
these agent → UI events. Its key idea: **each block of a reply is its own
message with its own id**. A thought is one message (`r1`), the text is
another (`a1`). Every delta names its message:

```
REASONING_MESSAGE_START   { messageId: "r1" }
REASONING_MESSAGE_CONTENT { messageId: "r1", delta: "They said " }
TEXT_MESSAGE_START        { messageId: "a1" }
REASONING_MESSAGE_CONTENT { messageId: "r1", delta: "hi." }       ← interleaved: still fine
TEXT_MESSAGE_CONTENT      { messageId: "a1", delta: "Hello!" }
```

The app never has to guess where a delta goes: it finds the part with that id
and appends. That's what makes everything else simple.

When a block ends, the server saves a `message.completed` **with the same id**
holding the full content. The app replaces the streamed text with it. Same id,
so nothing shows twice.

---

## 4. One message, every event

You type "hi" in a chat that's idle. Here is every event, in order, with who
makes it:

```mermaid
sequenceDiagram
  participant App as App (you)
  participant API as POST /messages
  participant Run as Runner
  participant Log as EventLog
  participant SSE as /api/stream (each device)

  App->>API: { text: "hi", clientMessageId }
  API->>Log: save message.completed (user "hi")   [id 41]
  Log-->>SSE: id 41
  API->>Log: save run.queued                      [id 42]
  Log-->>SSE: id 42
  API->>Run: wake()
  Run->>Log: save run.started                     [id 43]
  Log-->>SSE: id 43
  API-->>App: 202 { run }
  Note over Run: pi streams the model's reply
  Run->>Log: live REASONING_MESSAGE_START r1
  Log-->>SSE: (no id)
  Run->>Log: live REASONING_MESSAGE_CONTENT r1 ×N
  Log-->>SSE: ×N
  Run->>Log: live REASONING_MESSAGE_END r1
  Run->>Log: save message.completed (reasoning r1)   [id 44]
  Log-->>SSE: id 44
  Run->>Log: live TEXT_MESSAGE_START a1, CONTENT ×N, END
  Log-->>SSE: ×N
  Run->>Log: save message.completed (assistant a1)   [id 45]
  Log-->>SSE: id 45
  Run->>Log: save run.finished (completed)           [id 46]
  Log-->>SSE: id 46
```

Notice that the `POST` doesn't wait for the reply. It answers `202 Accepted`
straight away. The reply only ever arrives through the stream. That's why
the same reply appears on your phone too: it isn't an answer to the laptop's
request, it's an event for *you*.

---

## 5. Server: making events

### pi → PiRuntime

[core/src/runtime/pi-runtime.ts](../packages/core/src/runtime/pi-runtime.ts)

pi streams the model's reply as its own events: `text_start`, `text_delta`,
`thinking_delta`, … each with a `contentIndex` (block 0, block 1, …).
`translateUpdate` (line 125) turns each into AG-UI:

```ts
case "text_start": {
  const block: OpenBlock = { messageId: uuidv7(), kind: "text" }   // a new block gets a fresh id
  openBlocks.set(update.contentIndex, block)                       // remember: pi's block 1 = our "a1"
  return [{ type: EventType.TEXT_MESSAGE_START, messageId: block.messageId, role: "assistant" }]
}

case "text_delta": {
  const block = openBlocks.get(update.contentIndex)                // which of our ids is pi's block 1?
  ...
  return [{ type: EventType.TEXT_MESSAGE_CONTENT, messageId: block.messageId, delta: update.delta }]
}
```

`openBlocks` is the translation table: pi's `contentIndex` → our `messageId`.
It's only needed while a block is open.

When a block ends, `closeBlock` (line 173) returns **two** things: the AG-UI
`..._END` event (live), and a `message.completed` with the full text (to save).

This is the only file that knows pi exists. Swap pi for another agent library
and nothing below changes.

### Runner

[core/src/chat/runner.ts](../packages/core/src/chat/runner.ts) `execute` (line 97)
reads the runtime's events and sorts them into the two kinds:

```ts
for await (const event of this.runtime.run(input, controller.signal)) {
  if (event.type === "message.completed") {
    this.events.save(run.userId, run.chatId, run.id, { ... })   // finished block → saved
    continue
  }
  if (event.type === "finished") { ...; continue }              // how it ended
  this.events.live(run.userId, run.chatId, run.id, event)       // anything else → live
}
```

`for await` pulls events one at a time as pi produces them. The Runner adds
*where* the event belongs (user, chat, run) and hands it to the EventLog.

---

## 6. Server: the EventLog, the switchboard

[core/src/chat/event-log.ts](../packages/core/src/chat/event-log.ts). Everything
going to the apps passes through here. It holds two things in memory:

```ts
private listeners = new Map<string, Set<StreamListener>>()     // line 53: userId → open streams
private runsInProgress = new Map<string, RunInProgress>()      // line 56: runId → its live events so far
```

A **listener** is just a function `(event) => void`. Each open
`/api/stream` connection registers one. Two devices = two listeners for the
same user.

### `subscribe` (line 175): "call me with this user's events"

```ts
let userListeners = this.listeners.get(userId)
if (!userListeners) {                      // first device of this user
  userListeners = new Set()
  this.listeners.set(userId, userListeners)
}
userListeners.add(listener)

return () => {                             // the caller keeps this to unsubscribe later
  userListeners.delete(listener)
  if (userListeners.size === 0) {
    this.listeners.delete(userId)          // last device gone: forget the user
  }
}
```

### `push` (line 253): call every listener of one user

```ts
for (const listener of userListeners) {
  try {
    listener(event)
  } catch {
    // one broken connection must not stop the others
  }
}
```

This is the entire "broadcast". It's synchronous: when `push` returns, every
device's listener has the event.

### `save` (line 63) = `store` + `publish`

```ts
save(userId, chatId, runId, data) {
  const event = this.store(userId, chatId, runId, data)   // INSERT INTO event … RETURNING → gets its id
  this.publish(userId, event)                              // then push it
  return event
}
```

Stored **first**, then pushed. So any event a device sees with an id is
already in the database, and a reconnect can always find it again.

Why are `store` and `publish` also separate methods? For transactions: when
you send a message, the run row and the message event are written in one
transaction ([run-service.ts](../packages/core/src/chat/run-service.ts)
`enqueue`). The event is stored inside it and published only after commit,
so no device ever hears about something that was rolled back.

`publish` (line 84) does one more thing:

```ts
if (event.type === "message.completed") {
  this.forgetLiveEventsOf(event.runId, event.message.id)   // the words of "a1" are now saved as a whole
}
```

Once block `a1` is saved, its live events are no longer needed: a device
that connects now will get the saved message instead of replaying the words.

### `live` (line 145): push a word, and keep it

```ts
const event: LiveEvent = { ...data, chatId, runId }
let run = this.runsInProgress.get(runId)
if (!run) { run = { userId, events: [] }; this.runsInProgress.set(runId, run) }
run.events.push(event)          // keep it: a device that connects mid-reply needs it
this.push(userId, event)        // and send it now
```

`runsInProgress` is the answer to "I opened the app halfway through a reply,
where's the beginning?". `endLive` (line 159) drops the run when it finishes
(the Runner calls it in its `finally`).

### `follow` (line 203): one device's stream

This is the heart of the server side. It's an **async generator**
(`async *`): a function that `yield`s values one at a time, and the caller
pulls them with `for await`. Each `yield` = one event to send down the pipe.

```ts
async *follow(userId, lastId, signal) {
  const waiting: StreamEvent[] = []          // events that arrived, not yet sent
  let wakeUp: (() => void) | null = null     // set while we're asleep

  // (A) start listening FIRST
  const stopListening = this.subscribe(userId, (event) => {
    waiting.push(event)
    if (wakeUp) wakeUp()                     // we were asleep: wake up, there's work
  })
  ...
  // (B) then read what came before
  let missed = []
  if (lastId !== null) missed = this.after(userId, lastId)   // saved events after the device's last id
  const inProgress = this.liveSoFar(userId)                  // replies still being written

  try {
    for (const event of missed) yield event       // 1. what you missed
    for (const event of inProgress) yield event   // 2. replies in progress, from START

    while (!signal.aborted) {                     // 3. forever, until the connection closes
      const next = waiting.shift()
      if (next) { yield next; continue }
      await new Promise((resolve) => { wakeUp = resolve })   // sleep until push() wakes us
      wakeUp = null
    }
  } finally {
    stopListening()                               // connection closed: unsubscribe
    ...
  }
}
```

Two details make it correct:

**Listen first, then read.** If it read the database first and subscribed
after, an event saved in between would be lost. Subscribing first means any
new event lands in `waiting`. And (A) and (B) run in the same synchronous
step (no `await` between them), so nothing can happen in between at all:
Node runs one thing at a time, and the next event can only be produced after
this code reaches an `await`.

**The `wakeUp` trick.** When there's nothing to send, the loop must sleep
without burning CPU. It creates a Promise and stores its `resolve` function
in `wakeUp`. The Promise stays pending, so the loop is parked. When the
listener gets an event, it calls `wakeUp()`, the Promise resolves, and the
loop continues and sends it. Closing the connection does the same (`onClose`)
so the loop can notice `signal.aborted` and end.

---

## 7. Server: the stream route

[server/src/routes/stream.ts](../apps/server/src/routes/stream.ts) turns
`follow` into HTTP. The whole route:

```ts
streamRoutes.get("/", (c) => {
  const userId = c.get("userId")                                  // from the bearer token (auth middleware)
  const lastId = lastEventIdOf(c.req.header("Last-Event-ID"))     // null on a first connect

  return streamSSE(c, async (stream) => {                         // Hono: sets Content-Type: text/event-stream, keeps it open
    const closed = new AbortController()
    stream.onAbort(() => closed.abort())                          // the app went away → stop follow()

    const keepAlive = setInterval(() => {
      stream.write(": keep-alive\n\n")                            // a comment every 20s
    }, KEEP_ALIVE_MS)

    try {
      for await (const event of core.events.follow(userId, lastId, closed.signal)) {
        await stream.writeSSE(toSSEMessage(event))                // write "id: …\ndata: {…}\n\n"
      }
    } finally {
      clearInterval(keepAlive)
    }
  })
})
```

`toSSEMessage` (line 72): saved events get an `id:` line, live ones don't.

```ts
const data = JSON.stringify(event)
if ("id" in event) return { id: String(event.id), data }
return { data }
```

The response stays open as long as the `for await` loop runs, which is
forever, until the app disconnects. **Closing the stream never stops a run.**
Runs belong to the Runner; the stream only watches.

---

## 8. Client: reading the stream

[client/src/lib/live.tsx](../packages/client/src/lib/live.tsx). One
`LiveStream` object for the whole app, created by `LiveProvider` when you're
signed in ([App.tsx](../packages/client/src/App.tsx) wraps the router in it).

### `openStream` (in [client.ts](../packages/client/src/lib/client.ts))

A plain `fetch` with three headers: `Accept: text/event-stream`, the bearer
token, and `Last-Event-ID` if we have one. It returns as soon as the response
*headers* arrive. The body keeps coming.

### `follow` (line 77): stay connected

```ts
while (!signal.aborted) {
  try {
    const response = await this.client.openStream(this.lastEventId, signal)
    retryMs = FIRST_RETRY_MS                       // connected: reset the backoff
    this.connected()                               // tell screens "reload what you show"
    await readMessages(response, (id, data) => this.receive(id, data))   // runs until the connection ends
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return        // signed out: stop
  }
  if (signal.aborted) return
  await wait(retryMs)                              // connection dropped: wait 1s, 2s, 4s … 30s
  retryMs = Math.min(retryMs * 2, LAST_RETRY_MS)
}
```

`readMessages` only returns when the connection ends (server restart, wifi
drop, laptop sleep). Then the loop waits and connects again, sending
`lastEventId`.

### `readMessages` (line 156): bytes → messages

The network delivers **chunks**, and a chunk boundary can fall anywhere,
even in the middle of a JSON string. Example of two chunks:

```
chunk 1:  'data: {"type":"TEXT_MESSAGE_CONTENT","delta":"Hel'
chunk 2:  'lo"}\n\ndata: {"type":"TEXT_MESSAGE_END"}\n\n'
```

So it keeps a `buffer` and only cuts out complete messages:

```ts
const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()   // bytes → text
let buffer = ""

while (true) {
  const { value, done } = await reader.read()      // wait for the next chunk
  if (done) return                                 // connection ended
  buffer += value

  let end = buffer.indexOf("\n\n")                 // a blank line ends a message
  while (end !== -1) {                             // a chunk can hold several messages
    const message = buffer.slice(0, end)           // one complete message
    buffer = buffer.slice(end + 2)                 // the rest waits for more chunks
    // read its "id:" and "data:" lines; ":" comment lines are skipped
    ...
    onMessage(id, dataLines.join("\n"))
    end = buffer.indexOf("\n\n")
  }
}
```

After chunk 1 there's no `\n\n` yet, so nothing happens. After chunk 2 there
are two complete messages, handled one after the other.

### `receive` (line 109): one message → everyone

```ts
if (id !== null) this.lastEventId = id     // remember the last saved event, for reconnecting
const event = JSON.parse(data) as StreamEvent
this.keep(event)                           // the client's own copy of replies in progress
for (const listener of this.listeners) {
  listener(event)                          // every screen that subscribed
}
```

### `keep` (line 122): the client's buffer of replies in progress

The same idea as the server's `runsInProgress`, for the same reason: a chat
you open in the middle of a reply needs the reply's beginning. The app has
been receiving everything since it connected (the connection is app-wide, not
per chat), so it simply remembers:

- a live event → append to its run's list;
- `message.completed` → drop the live events of that message (it's saved now);
- `run.finished` → drop the whole run.

`connected()` (line 101) clears it, because after a reconnect the server
sends the replies in progress again from their START.

### `LiveProvider` (line 208): connect while signed in, and refresh lists

```ts
useEffect(() => {
  const stopListening = live.subscribe((event) => {
    if (event.type === "run.queued") invalidate ["agents", agentId, "chats"]   // chat moved to the top
    if (event.type is run.queued / run.started / run.finished) invalidate ["runs", "active"]   // "Working…"
  })
  ...
  live.follow(connection.signal)            // connect (not awaited: it runs forever)
  return () => { connection.abort(); ... }  // signed out / unmounted: disconnect
}, [live, queryClient])
```

`invalidateQueries` tells TanStack Query "this data is stale". Any component
showing it refetches it. That's how the chat list and "Working…" update
without any of their code knowing about the stream.

---

## 9. Client: one chat on screen

[client/src/screens/chat/use-chat-thread.ts](../packages/client/src/screens/chat/use-chat-thread.ts).
This hook turns "all my events" into "this chat's thread".

### The problem it solves: loading while events keep arriving

When you open a chat, the app has to fetch its history (`GET /messages`),
which takes, say, 80ms. Events don't stop during those 80ms. If the hook
ignored them, it would lose them. If it applied them before the history
arrived, `load(history)` would then overwrite them.

So `loadChat` (line 101) does it in this order:

```mermaid
sequenceDiagram
  participant H as useChatThread
  participant S as LiveStream
  participant API as Server

  H->>S: subscribe (loading = true)
  H->>API: GET /chats/:id/messages, GET /runs/active
  S-->>H: events arrive meanwhile
  Note over H: saved ones → arrivedWhileLoading<br/>live ones → ignored (LiveStream keeps them)
  API-->>H: history + active runs
  H->>H: 1. load(history)
  H->>H: 2. runs still going: queued → dim your message, running → RUN_STARTED
  H->>S: 3. liveSoFar(chatId) → apply each
  H->>H: 4. apply arrivedWhileLoading
  Note over H: loading = false
  S-->>H: 5. every new event → handle(event)
```

Why is it safe if something is applied twice (an event that's in the history
*and* in `arrivedWhileLoading`)? Because everything finds its place by id: a
user message that's already there is skipped, a block is replaced, and
`RUN_STARTED` on a turn that's already open changes nothing.

`loads` (a counter) handles a reconnect starting a second load while the
first is still in flight: only the newest one applies its result.

### `handle` (line 79): one event → one change to the thread

| Event | What happens |
|---|---|
| `message.completed` | `applyMessage(message, runId)`: your message is added, or a reply block settles to its saved content. User messages are remembered by run (`userMessageOf`). |
| `run.queued` | Your message is dimmed (`pending`): it waits behind the reply in progress. |
| `run.started` | Your message is no longer dimmed; `RUN_STARTED` opens the reply's turn (spinner, timer). |
| `run.finished` | `RUN_FINISHED` closes the turn (shows "Worked for 4s"), or `RUN_ERROR` shows the reason. |
| AG-UI live event | `apply(event, runId)`: the word goes into its block. |

`apply`, `applyMessage` and `load` come from Opaline's `useAGUIThread()`.
They're `setMessages(current => …)` underneath, so every event is one React
state update, and React redraws only what changed.

### `send` and `stop`

```ts
await client.sendMessage(chatId, text, crypto.randomUUID())
```

That's all `send` does. It doesn't add your message to the screen itself:
the server saves it and pushes `message.completed` down the stream within
milliseconds, and it appears through `handle` like everything else, on every
device at once. `clientMessageId` makes a double-click or a retried request
count once.

`stop` calls `POST /runs/:id/cancel` for the run that's going. The server
aborts the model request; what was written is saved, and `run.finished`
(cancelled) arrives through the stream.

---

## 10. Opaline: events become the thread

`~/solin/opaline-ui/packages/ui/src/thread/ag-ui.ts`. Plain functions: give
them the current messages and an event, they return the new messages. No
network, no React (except the small `useAGUIThread` wrapper). This is why the
thread UI isn't tied to O at all: any app that speaks AG-UI can drive it.

The thread's shape: a **turn** is one assistant message whose `parts` are the
blocks. In O, a turn's id is the run id.

Here's the thread after each event of a reply, for run `run-1`:

```
RUN_STARTED run-1
  → [ you: "hi", turn run-1 { status: streaming, parts: [] } ]

REASONING_MESSAGE_START r1
  → turn run-1 parts: [ reasoning r1 "" (streaming) ]

REASONING_MESSAGE_CONTENT r1 "They said "
REASONING_MESSAGE_CONTENT r1 "hi."
  → parts: [ reasoning r1 "They said hi." (streaming) ]

TEXT_MESSAGE_START a1                ← starting text closes the open thought
  → parts: [ reasoning r1 "They said hi." (done), text a1 "" ]

TEXT_MESSAGE_CONTENT a1 "Hello!"
  → parts: [ reasoning r1 …, text a1 "Hello!" ]

message.completed a1 "Hello!"  (applyAGUIMessage)
  → same: part a1 is replaced by its saved content

RUN_FINISHED run-1
  → turn run-1 { status: done, durationMs: 2000 }
```

The thread component then decides how to draw it: parts before the final
text fold under "Worked for 2s", and the text is the reply.

How a turn is found (`findTurn`): by the run id when given (O always gives
it), else the last turn still streaming. If there's none, `updateTurn`
creates it, at the end, but **above** user messages still marked `pending`.
That's how a message you sent while the agent was answering stays below the
answer it was waiting for.

---

## 11. The hard cases

**You open a chat in the middle of a reply.** The history has everything
saved so far (your message, maybe a finished thought). `liveSoFar(chatId)`
has the block being written, from its START. Applied in that order, the
thread looks exactly as if you'd watched from the beginning, and new words
continue from there.

**The connection drops mid-reply** (wifi, sleep, server restart). `follow`
reconnects with `Last-Event-ID: 45`. The server sends saved events after 45,
then the replies in progress from their START. On the client, `connected()`
clears the kept live events and every open chat reloads (`onConnect` →
`loadChat`), so the replay doesn't double the text.

**Two devices.** Each has its own connection and listener. `push` calls both.
Send from the laptop and the phone shows your message and the reply live too.

**You send while the agent is answering.** The new run is `queued`; your
message is saved and shown dimmed. The Runner only runs one run per chat at a
time. When the first finishes, `wake()` starts yours: `run.started` un-dims it
and its turn opens below it.

**Stop.** `cancel` aborts the run's `AbortController`. The signal reaches pi
and the HTTP request to the model. PiRuntime closes the open blocks with what
was written, so they're saved, then `run.finished` with status `cancelled`.

**The server restarts mid-run.** The model request died with the process. At
startup the Runner marks runs left `running` as failed ("The server restarted
while this was running."). Apps reconnect, reload, and see that.

**Many users.** `listeners` is keyed by user: `push` only ever reaches that
user's connections. Nobody hears anyone else's events.

---

## 12. Making any other UI live

There are two ways, and the app already uses both:

**1. Refetch on an event.** The simplest. Subscribe in `LiveProvider` and
invalidate the query whose data changed. The component keeps using
`useQuery` and never knows about the stream. "Working…" on agent cards works
like this: `run.started` / `run.finished` → invalidate `["runs", "active"]` →
`AgentCard` refetches and redraws.

**2. Apply each event to local state.** For things that change many times a
second, like a reply being typed. Subscribe with `useLive().subscribe` in a
hook and turn each event into a state update, as `useChatThread` does.

To make something new live (say, memory changing in Phase 4):

1. Add a saved event type in `protocol/src/events.ts`, e.g.
   `{ type: "memory.changed"; agentId; name }`.
2. Call `events.save(...)` where the change happens in core.
3. In the client, either invalidate the memory query in `LiveProvider`, or
   subscribe in the screen that shows it.

Nothing about the stream, SSE or reconnecting needs to change. The pipe
carries any event.

---

## 13. Watch it yourself

See the raw stream in a terminal. Sign in on the web app, copy the token
(DevTools → Application → Local Storage → `auth-token`), then:

```bash
curl -N -H "Authorization: Bearer YOUR_TOKEN" http://localhost:3000/api/stream
```

`-N` turns off curl's buffering so lines print as they arrive. Send a message
from the app and watch the events from [section 4](#4-one-message-every-event)
scroll by. Stop curl, send another message, then reconnect with what you last
saw:

```bash
curl -N -H "Authorization: Bearer YOUR_TOKEN" -H "Last-Event-ID: 45" http://localhost:3000/api/stream
```

You get the saved events after 45 immediately, then it waits for new ones.

### Reading order for the code

1. [protocol/src/events.ts](../packages/protocol/src/events.ts): the two kinds of events
2. [pi-runtime.ts](../packages/core/src/runtime/pi-runtime.ts) `translateUpdate`, `closeBlock`
3. [runner.ts](../packages/core/src/chat/runner.ts) `execute`
4. [event-log.ts](../packages/core/src/chat/event-log.ts) `save`, `live`, `push`, then `follow`
5. [routes/stream.ts](../apps/server/src/routes/stream.ts)
6. [lib/live.tsx](../packages/client/src/lib/live.tsx) `follow`, `readMessages`, `receive`, `keep`, `LiveProvider`
7. [use-chat-thread.ts](../packages/client/src/screens/chat/use-chat-thread.ts) `loadChat`, `handle`
8. Opaline `thread/ag-ui.ts` `applyAGUIEvent`, `applyAGUIMessage`
9. Tests: [events.test.ts](../packages/core/test/events.test.ts) "following the stream", [stream.test.ts](../apps/server/test/stream.test.ts)
