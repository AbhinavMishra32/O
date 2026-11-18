# Phase 3 — Chat

**Status:** 🚧 in progress · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-3--chat)

After this phase you can talk to any of your agents. The reply streams in word by word, thinking shows live, Stop works, and closing the app mid-reply loses nothing.

| # | Substep | What |
|---|---|---|
| 3.0 | [Skeleton](#30--skeleton) | every type and interface in its file, and how they connect |
| 3.1 | [Runtime](#31--runtime) | `PiRuntime`: one turn through pi, our events out |
| 3.2 | [Chats](#32--chats) | `chat` table, `ChatService`, routes |
| 3.3 | [Runs & events](#33--runs--events) | `run` + `event` tables, queueing, the saved log |
| 3.4 | [Live stream](#34--live-stream) | live deltas, `GET /api/stream` (SSE), reconnects |
| 3.5 | [Runner](#35--runner) | runs the queue: context → pi → events → status, Stop. **First real reply.** |
| 3.6 | Chat UI | chat list, thread, live text and thinking, Stop |
| 3.7 | [Keeps going](#37--keeps-going) | restarts, busy models, long chats, writing while the agent works |

---

## The model

The same one Anthropic Managed Agents, OpenAI, Letta, LangGraph and pi use:

```
agent (definition)  →  chat (one conversation)  →  run (one turn)  →  events (what happened, in order)
```

- An **agent** is what you defined in Phase 2. It has no status.
- A **chat** is one conversation with it. An agent can have many.
- A **run** is the agent answering one message. **The run has the status:** `queued → running → completed | failed | cancelled`.
- **Events** are the record: every message and every change of a run, saved in order with an id that only goes up.

---

## How it all connects

### The pieces

Arrows point from the caller to what it calls.

```mermaid
flowchart LR
  subgraph Client["Client (desktop / web)"]
    UI["Chat screen"]
  end

  subgraph Server["apps/server: routes"]
    ChatsRoute["routes/chats.ts<br/>chats, messages"]
    RunsRoute["routes/runs.ts<br/>cancel"]
    StreamRoute["routes/stream.ts<br/>GET /api/stream (SSE)"]
  end

  subgraph Core["packages/core"]
    subgraph ChatFolder["chat/"]
      ChatService["ChatService"]
      RunService["RunService"]
      EventLog["EventLog"]
      Runner["Runner"]
      Context["buildRunInput()"]
    end
    subgraph RuntimeFolder["runtime/  (swap point #1)"]
      AgentRuntime(["AgentRuntime<br/>interface"])
      PiRuntime["PiRuntime"]
    end
    subgraph AgentsFolder["agents/  (Phase 2)"]
      AgentService["AgentService"]
      MemoryService["MemoryService"]
    end
    ModelsService["models/ModelsService<br/>(Phase 1)"]
  end

  DB[("Postgres<br/>chat · run · event · queue")]
  Model["Model API<br/>(Anthropic, OpenAI…)"]

  UI -- "POST" --> ChatsRoute
  UI -- "POST" --> RunsRoute
  StreamRoute -- "SSE events" --> UI

  ChatsRoute --> ChatService
  ChatsRoute -- "send" --> Runner
  RunsRoute -- "cancel" --> Runner
  StreamRoute -- "after · liveSoFar · subscribe" --> EventLog

  Runner --> RunService
  Runner --> EventLog
  Runner --> Context
  Runner --> AgentService
  Runner --> AgentRuntime
  PiRuntime -. implements .-> AgentRuntime
  PiRuntime --> ModelsService
  PiRuntime --> Model

  ChatService --> AgentService
  ChatService --> EventLog
  RunService --> ChatService
  RunService --> EventLog

  ChatService --> DB
  RunService --> DB
  EventLog --> DB
```

### The types

What each type holds and which types it's made of. Everything in `@app/protocol` crosses the wire; the rest stays in core.

```mermaid
classDiagram
  direction LR

  namespace protocol {
    class ChatInfo {
      id
      agentId
      title
      createdAt
      updatedAt
    }
    class RunInfo {
      id
      chatId
      agentId
      status: RunStatus
      stopReason: StopReason
      error
      createdAt
      startedAt
      finishedAt
    }
    class Message {
      <<AG-UI union>>
      UserMessage
      ReasoningMessage
      AssistantMessage
    }
    class AssistantMessage {
      <<AG-UI>>
      id
      role: assistant
      content: string
    }
    class SavedEvent {
      id: number, only goes up
      chatId
      runId
      message.completed
      run.queued / started / finished
    }
    class LiveEvent {
      <<AG-UI events>>
      chatId
      runId
      TEXT_MESSAGE_START / CONTENT / END
      REASONING_MESSAGE_START / CONTENT / END
    }
    class StreamEvent {
      <<union>>
      SavedEvent
      LiveEvent
    }
  }

  namespace core {
    class RunRecord {
      userId
    }
    class RunOutcome {
      status
      stopReason
      error
    }
    class RunInput {
      userId
      provider
      model
      systemPrompt
      history: Message[]
    }
    class RuntimeEvent {
      <<union>>
      LiveEventData
      message.completed
      finished
    }
    class AgentRuntime {
      <<interface>>
      run(input, signal) AsyncIterable~RuntimeEvent~
    }
  }

  ChatInfo "1" --> "many" RunInfo : has runs
  RunInfo <|-- RunRecord : adds owner
  Message <|-- AssistantMessage
  StreamEvent --> SavedEvent
  StreamEvent --> LiveEvent
  SavedEvent --> Message : message.completed
  SavedEvent --> RunInfo : run.*
  RunInput --> Message : history
  AgentRuntime --> RunInput : takes
  AgentRuntime --> RuntimeEvent : yields
  RuntimeEvent --> LiveEvent : same deltas
  RuntimeEvent --> AssistantMessage : message.completed
```

### One message, start to finish

```mermaid
sequenceDiagram
  autonumber
  participant App as App (any device)
  participant Route as routes/chats.ts
  participant Runner
  participant Runs as RunService
  participant Log as EventLog
  participant Pi as PiRuntime
  participant Model as Model API

  App->>Route: POST /api/chats/:id/messages {text, clientMessageId}
  Route->>Runner: send()
  Runner->>Runs: enqueue()
  Runs->>Log: save(message.completed: your message)
  Runs->>Log: save(run.queued)
  Log-->>App: SSE (saved, with id)
  Route-->>App: 202 + run
  Runner->>Runs: nextToStart() → markRunning()
  Runs->>Log: save(run.started)
  Runner->>Pi: run(buildRunInput(...), signal)
  Pi->>Model: stream request
  loop while the model writes
    Model-->>Pi: tokens
    Pi-->>Runner: TEXT_MESSAGE_CONTENT / REASONING_MESSAGE_CONTENT
    Runner->>Log: live(delta)
    Log-->>App: SSE (live, no id)
  end
  Pi-->>Runner: TEXT_MESSAGE_END + message.completed, finished
  Runner->>Log: save(message.completed: the reply)
  Runner->>Runs: finish(completed)
  Runs->>Log: save(run.finished)
  Log-->>App: SSE (saved)
  Note over App,Log: Stop = POST /api/runs/:id/cancel → Runner aborts the signal → Pi cancels the request → the reply so far is saved → run.finished (cancelled)
```

---

## 3.0 — Skeleton

### What it does
Puts every type and interface of Phase 3 into the file it will live in, with bodies that throw `not built yet: 3.x`. Nothing new runs yet. It's the map of the phase: read it to see where everything goes before any of it is built.

### Where everything lives

| File | What | Built in |
|---|---|---|
| [`packages/protocol/src/messages.ts`](../packages/protocol/src/messages.ts) | `Message`: AG-UI's user, reasoning and assistant messages | 3.0 ✅ |
| [`packages/protocol/src/chats.ts`](../packages/protocol/src/chats.ts) | `ChatInfo`, `RunInfo`, `RunStatus`, `StopReason`, `SendMessageRequest` | 3.0 ✅ |
| [`packages/protocol/src/events.ts`](../packages/protocol/src/events.ts) | `SavedEvent`, `LiveEvent` (AG-UI's streaming events), `StreamEvent` | 3.0 ✅ |
| [`core/src/runtime/agent-runtime.ts`](../packages/core/src/runtime/agent-runtime.ts) | `AgentRuntime`, `RunInput`, `RuntimeEvent`: swap point #1 | 3.0 ✅ |
| [`core/src/runtime/pi-runtime.ts`](../packages/core/src/runtime/pi-runtime.ts) | `PiRuntime`: the only file that knows pi's agent | 3.1 ✅ |
| [`core/src/chat/chat-service.ts`](../packages/core/src/chat/chat-service.ts) | `ChatService`: create, list, rename, delete, messages | 3.2 ✅ |
| [`core/src/chat/run-service.ts`](../packages/core/src/chat/run-service.ts) | `RunService`: the run table is the queue | 3.3 ✅ |
| [`core/src/chat/event-log.ts`](../packages/core/src/chat/event-log.ts) | `EventLog`: save then push; live deltas; reconnects | 3.3 ✅ / 3.4 ✅ |
| [`core/src/chat/context.ts`](../packages/core/src/chat/context.ts) | `buildRunInput()`: what the model sees | 3.5 ✅ |
| [`core/src/chat/runner.ts`](../packages/core/src/chat/runner.ts) | `Runner`: send, cancel, run the queue | 3.5 ✅ |
| [`packages/db/src/schema/chats.ts`](../packages/db/src/schema/chats.ts) | the `chat`, `run` and `event` tables | 3.2 ✅ / 3.3 ✅ |
| [`apps/server/src/routes/chats.ts`](../apps/server/src/routes/chats.ts) | chat and message routes | 3.2 ✅ / 3.5 ✅ |
| [`apps/server/src/routes/runs.ts`](../apps/server/src/routes/runs.ts) | `POST /api/runs/:id/cancel` | 3.5 ✅ |
| [`apps/server/src/routes/stream.ts`](../apps/server/src/routes/stream.ts) | `GET /api/stream` (SSE) | 3.4 ✅ |

Every file's header comment says what it **uses**, what **uses it**, and in which substep it's **built**.

### Why it's shaped like this

- **Four services, not seven.** The plan had a separate event log and live bus; they're one `EventLog` because saving and pushing must always happen together, in that order. The queue is the `run` table itself (`RunService.nextToStart`), not a separate inbox.
- **`RunService` stores, `Runner` runs.** Reading and writing runs is plain database work and easy to test. Running them (AbortControllers, pi, timing) is the runner's. Routes only ever call `runner.send` and `runner.cancel`.
- **The runtime is an interface with one method.** `run(input, signal)` returns an async iterable of events: the same shape as pi's `agentLoop`, Letta's `stream()` and OpenAI's streamed result. A `for await` loop in the runner reads it.
- **Protocol types are shared, not copied.** The client will import `@app/protocol` too (3.6), so a change to an event's shape breaks the build on both sides instead of silently at runtime.
- **Left out on purpose:** tools (Phase 4), thinking level and agent versions (when needed), runner leases and Redis (Phase 9, when runners move to their own processes). At startup, a run left `running` by a crash is simply marked failed.

### What's next
**3.1:** `PiRuntime`, the first stub to become real.

---

## 3.1 — Runtime

### What it does
Runs one turn of an agent through pi: our chat in, **AG-UI** events out. Give it the agent's instructions and the chat so far, and it streams the reply back word by word, its thinking and its text each as their own AG-UI message, then each finished message and why it stopped. Aborting the signal stops it mid-reply and keeps what was written.

### How it works
[`PiRuntime.run(input, signal)`](../packages/core/src/runtime/pi-runtime.ts), step by step:

```
runtime.run({ userId, provider, model, systemPrompt, history }, signal)

1. models.forUser(userId).getModel(provider, model)
      the same pi models Phase 1 built: this user's own API keys and subscriptions
      not found → throws "The model openai/x isn't available"

2. toPiMessages(input)
      [ { role: "system", content: systemPrompt },          ← skipped if empty
        { role: "user", content: "..." },
        { role: "assistant", content: [text, text] },         ← one old reply's text messages, joined
        { role: "user", content: "..." } ]                    ← the message being answered
      old thinking (role "reasoning") is left out

3. agentLoopContinue({ messages }, { model, convertToLlm }, signal, models.streamSimple)
      pi's agent loop, continuing from the conversation we hand it

4. for await (const event of piEvents)  — translate as they arrive.
   pi numbers a reply's blocks (contentIndex); AG-UI gives each block its own message.
   So each block gets a new id when it starts, remembered by its index:
      thinking_start (index 0) → REASONING_MESSAGE_START   { messageId: r1, role: "reasoning" }
      thinking_delta (index 0) → REASONING_MESSAGE_CONTENT { messageId: r1, delta }
      thinking_end   (index 0) → REASONING_MESSAGE_END     { messageId: r1 }
                                 + message.completed       { id: r1, role: "reasoning", content }
      text_start     (index 1) → TEXT_MESSAGE_START        { messageId: a1, role: "assistant" }
      text_delta     (index 1) → TEXT_MESSAGE_CONTENT      { messageId: a1, delta }
      text_end       (index 1) → TEXT_MESSAGE_END          { messageId: a1 }
                                 + message.completed       { id: a1, role: "assistant", content }
      message_end, stopReason "error" → throws the provider's message ("Overloaded")
   then                               → { type: "finished", stopReason }
```

pi's stop reasons become ours: `stop` → `end_turn`, `length` → `max_tokens`, `aborted` → `cancelled`.

### The ideas in there

**An async generator.** `async *run()` is a function that `yield`s values over time instead of returning once. The caller reads it with `for await (const event of runtime.run(...))`, and each `yield` hands over the next event the moment pi produces it. pi's loop is itself an async iterable, so the whole thing is one loop translating another, with no buffering in between.

**AG-UI, the open standard for agent → UI streams.** The events are AG-UI's (`@ag-ui/core`), not our own. In AG-UI one reply isn't one message with blocks inside: each block (a piece of thinking, a piece of text) is its own message with its own id, in order. Every delta names its message, so the app appends it to the right one even if deltas of different blocks arrive mixed together; that's exactly what AG-UI's own client does (`messages.find(m => m.id === messageId)`, in `@ag-ui/client`'s `apply/default.ts`). A reply that goes thinking → text → thinking → text shows live exactly as it's saved: four messages, same ids, same content. Tool calls (Phase 4) attach to an assistant message with `TOOL_CALL_*` events.

**Every message it starts, it ends.** If Stop cuts a block off before pi ends it, the runtime closes it itself at the end of the reply: its END event, then `message.completed` with what was written.

**pi keeps nothing between turns.** pi has a stateful `Agent` class, but our chat history lives in the database (3.3). So we use pi's low-level `agentLoopContinue` and hand it the whole conversation each turn; pi's README shows this for "direct control". When tools arrive (Phase 4), the same loop runs them.

**The system prompt is a message.** In pi 1.0 the instructions are the first message of the transcript (`role: "system"`), not a separate field.

**Back to the model, one reply is one message again.** AG-UI splits a reply into several messages; models want one assistant message per reply. So `toPiMessages` joins a reply's text messages back into one, and leaves its thinking out: it was for that turn, and providers don't need it again (they'd want signatures we don't keep).

**Cancellation is a signal.** The `AbortSignal` goes straight into pi and on to the HTTP request to the model. When it's aborted, pi ends the reply with `aborted`; we still hand over what was written (`message.completed`), then `finished: cancelled`. A reply stopped before its first word isn't saved.

**Errors become exceptions.** pi reports a provider error as a message with `stopReason: "error"`. We turn it into a thrown `Error` with the provider's text, so the runner (3.5) has one simple rule: if `run()` throws, the run failed.

**pi upgraded to 1.0.4,** and `@earendil-works/pi-agent-core` and `@ag-ui/core` added. The Phase 1 code (models, sign-ins) needed no changes.

### Tests
[`packages/core/test/pi-runtime.test.ts`](../packages/core/test/pi-runtime.test.ts) uses pi's own **faux provider**, a fake model that streams scripted replies in small chunks, so there's no network and nothing for us to fake:
- streams the reply as an AG-UI text message, then hands over the finished message;
- gives each block of the reply its own message, so the live reply matches the saved one (built the way AG-UI's client builds it);
- ends every message it starts;
- sends the instructions and the whole chat to the model, without old thinking;
- stops when the signal is aborted, keeping and closing what was written so far;
- fails clearly when the model isn't available;
- turns a model error into a failure.

Also checked by hand against a real provider: one turn through a ChatGPT sign-in streamed three deltas and finished with `end_turn`.

### How it fits
Nothing calls `PiRuntime` yet. In 3.5 the runner calls `runtime.run()` and sends each event on: AG-UI events to `events.live`, each finished message to `events.save`. Everything outside this file only knows `AgentRuntime`.

### What's next
**3.2:** chats. The `chat` table, `ChatService` and its routes, so there's somewhere for messages to belong.

---

## 3.2 — Chats

### What it does
Each agent can now have chats: start one, list them (most recently used first), rename one, delete one. A chat is where messages will belong; sending them comes in 3.3–3.5.

### How it works

**The table**, [`schema/chats.ts`](../packages/db/src/schema/chats.ts):

| Column | What | Why |
|---|---|---|
| `id` | a UUIDv7 | made by core, sorts by creation time |
| `user_id` | the owner | every query filters by it directly, like `agent` |
| `agent_id` | which agent | deleting the agent deletes its chats (`onDelete: "cascade"`) |
| `title` | "New chat" at first | renamed by you |
| `created_at`, `updated_at` | milliseconds | `updated_at` moves with every change, so recent chats list first |

An index on `agent_id`, because "this agent's chats" is the common question. Migration [`0004_chats.sql`](../packages/db/drizzle/0004_chats.sql), generated by drizzle-kit.

**The service**, [`ChatService`](../packages/core/src/chat/chat-service.ts), as `core.chats`. Same shape as `AgentService`:

```
create(userId, agentId)        agents.checkOwnership → insert "New chat" → return it
list(userId, agentId)          agents.checkOwnership → this user's chats of this agent, newest first
get(userId, chatId)            findOwnChat → the chat, or "Chat not found"
rename(userId, chatId, title)  findOwnChat → trimmed, 1–100 characters → save, bump updatedAt
remove(userId, chatId)         findOwnChat → delete
messages(userId, chatId)       findOwnChat → events.messages(chatId)   (the event log arrives in 3.3)
checkOwnership(userId, chatId) for RunService, before queueing a message (3.3)
```

**The routes**, [`routes/chats.ts`](../apps/server/src/routes/chats.ts), written in the skeleton and now live:

```
GET    /api/agents/:agentId/chats    { chats: [...] }
POST   /api/agents/:agentId/chats    201 + the new chat
PATCH  /api/chats/:id                { title } → the renamed chat
DELETE /api/chats/:id                204
```

### The ideas in there

**Two levels of ownership, one rule.** A chat belongs to an agent, which belongs to a user. Asking about someone else's agent gives "Agent not found"; asking about someone else's chat gives "Chat not found". Either way the answer is 404 and reveals nothing, the same rule as Phase 2.

**Listing someone else's agent's chats is a 404, not an empty list.** An empty list would quietly confirm "that agent exists, it just has no chats".

**`userId` on the chat too.** The chat could find its owner through its agent, but every query would then need a join. One extra column keeps `WHERE id = ? AND user_id = ?` as simple as it is for agents.

**Messages aren't a column.** `messages()` reads the chat's `message.completed` events from the event log (3.3). Until then it throws "not built yet", but ownership is already checked first, so someone else's chat still gets a 404.

### Tests
- [`packages/core/test/chats.test.ts`](../packages/core/test/chats.test.ts): starts a chat; lists most recently used first; keeps each agent's chats separate; renames with trimming; checks titles; deletes; deletes with the agent; **Bob can't see or touch Alice's chats**.
- [`apps/server/test/chats.test.ts`](../apps/server/test/chats.test.ts): the same through the API, including **Bob gets 404 on every chat route**.

The migration was also applied to a copy of a real database: it upgrades cleanly.

### What's next
**3.3:** runs and the event log. The `run` and `event` tables, sending a message as a queued run, and reading a chat's messages back.

---

## 3.3 — Runs & events

### What it does
Sending a message now gets **stored**: your message is saved, and a run is queued to answer it. Every step is written to the event log, in order. A chat's messages can be read back, and a device that reconnects can ask for exactly what it missed. Nothing answers yet; the runner (3.5) will pick up the queued runs.

### How it works

**Two tables**, next to `chat` in [`schema/chats.ts`](../packages/db/src/schema/chats.ts), migration [`0005_runs_and_events.sql`](../packages/db/drizzle/0005_runs_and_events.sql):

| `run` | What |
|---|---|
| `id`, `user_id`, `chat_id`, `agent_id` | which turn, whose, where |
| `status` | `queued → running → completed / failed / cancelled` |
| `stop_reason`, `error` | why it ended, what went wrong |
| `client_message_id` | the app's id for the message; **unique per chat** |
| `created_at`, `started_at`, `finished_at` | its timeline |

| `event` | What |
|---|---|
| `id` | an integer that **only goes up** (1, 2, 3… across everyone) |
| `user_id`, `chat_id`, `run_id` | whose, which chat, which run |
| `type` | e.g. `message.completed`, copied out of `data` so it can be filtered on |
| `data` | the whole event, as JSON |

Deleting a chat deletes its runs and events (foreign keys, `onDelete: "cascade"`).

**Sending a message**, [`RunService.enqueue`](../packages/core/src/chat/run-service.ts):

```
runs.enqueue("alice", chatId, "What's new in AI?", "client-1")

1. chats.checkOwnership           not Alice's chat → "Chat not found"
2. already a run with "client-1"  in this chat? → return that run (sent twice = answered once)
3. cleanMessage                   not empty, at most 100 KB
4. in one transaction:
     insert run                    status "queued"
     events.save  #41  message.completed   { role: "user", content: "What's new in AI?" }
     events.save  #42  run.queued          { run }
     chats.touch                   the chat moves to the top of the list
5. return the run
```

**The queue**, `nextToStart()`: the oldest queued run of every chat that has nothing running. That's the whole rule:

```
chat A:  "one" (queued)  "two" (queued)        chat B:  "hello" (queued)
nextToStart() → [ "one", "hello" ]
markRunning("one")  → nextToStart() → [ "hello" ]          "two" waits: chat A is busy
finish("one")       → nextToStart() → [ "two", "hello" ]
```

**A run's life**, each step one saved event:

```
markRunning(runId)          status running, started_at        → #43 run.started  { run }
finish(runId, outcome)      completed | failed | cancelled,
                            stop_reason, error, finished_at   → #44 run.finished { run }
```

**The event log**, [`EventLog`](../packages/core/src/chat/event-log.ts), the saved half:

```
save(userId, chatId, runId, data)   insert → the event with its new id
after(userId, lastId)               this user's events with id > lastId, in order  (reconnects)
messages(chatId)                    this chat's message.completed events, in order  (history)
```

`GET /api/chats/:id/messages` now works: it's `chats.messages()`, which is `events.messages()` after the ownership check.

### The ideas in there

**The run table is the queue.** No separate queue to keep in sync: "what's waiting" is `WHERE status = 'queued'`, "what's busy" is `WHERE status = 'running'`. If the server restarts, the queue is still there. When runners move to their own processes (Phase 9), they read the same table.

**Idempotency key.** The app makes an id for every message it sends (`clientMessageId`). If a request is retried (flaky network, double click), the server sees the same id and returns the run it already made. The unique index on `(chat_id, client_message_id)` makes the database refuse a duplicate even if the check were ever bypassed. Two requests at the same instant can both miss the check; the index lets one in, and the other answers with that run.

**A transaction: all or nothing.** The run, your message and `run.queued` are written together. If any write failed, none of them would stay: never a run without its message, or a message nobody will answer.

**An id that only goes up.** `event.id` is the database's own counter. A device remembers the last id it saw; `after(lastId)` is then one indexed query (`event_user_id` on `(user_id, id)`) that returns exactly what it missed, in order. This is what 3.4's stream sends on reconnect.

**History is read from the log.** A chat's messages are its `message.completed` events, in order: your message, then each of the agent's AG-UI messages (thinking, text). There's no second copy of the conversation to drift out of sync.

**The apps never see the owner.** Core works with `RunRecord` (a run plus its `userId`); the events carry `RunInfo`, the same run without it.

**`core.runs`.** RunService is exposed on `core`, like `core.chats`, so tests (and later the runner) use the same instance.

### Tests
- [`packages/core/test/runs.test.ts`](../packages/core/test/runs.test.ts): saves your message and queues a run; the same message twice is queued once; checks the message; the chat moves to the top; **one run at a time per chat, different chats side by side**; queued → running → finished with an event for each step (and no owner in them); records why a run failed; a reconnecting device gets only what it missed; a chat's messages rebuilt in order; runs and events deleted with the chat; **Bob can't send to, see or hear Alice's chats**.
- [`apps/server/test/chats.test.ts`](../apps/server/test/chats.test.ts): `GET /api/chats/:id/messages` answers an empty list for a new chat.

The migration was also applied to a copy of a real database: it upgrades cleanly.

### How it fits
Saving doesn't push to the apps yet: 3.4 adds the live half of `EventLog` (`subscribe`, `live`) and `GET /api/stream`, which sends `after(lastId)` on connect. 3.5's runner calls `nextToStart`, `markRunning` and `finish`, and saves each finished AG-UI message from the runtime with `events.save`.

### What's next
**3.4:** the live stream. `EventLog` pushes each event to the user's open streams as it's saved, keeps a running reply's AG-UI deltas for devices that connect mid-reply, and `GET /api/stream` (SSE) resumes with `Last-Event-ID`. The transport choice (A or B) is made there.

---

## 3.4 — Live stream

### What it does
Each device opens **one stream**, `GET /api/stream`, and everything happening in your chats arrives on it as it happens: saved events (your message, the run starting and finishing, each finished message) and AG-UI streaming events (a reply being written, word by word). A device that drops and reconnects gets exactly what it missed, plus any reply still being written, from its start.

We chose **one stream per device** (option A) over AG-UI's usual "the POST that starts a run streams that run": the same reply has to reach several windows and your phone, survive reconnects, and (Phase 7) approval cards must reach every device. The events on it are still AG-UI's.

### How it works

**`EventLog`, the live half**, [`event-log.ts`](../packages/core/src/chat/event-log.ts):

```
save(...)                store in the event table, then push to the user's listeners
store(...) + publish(...)  the same, in two steps: store inside a transaction,
                           publish once it's committed (RunService.enqueue does this)
live(userId, chatId, runId, AG-UI event)
                         push it, and keep it in that run's in-progress list
endLive(runId)           the run finished: forget its live events
liveSoFar(userId)        the live events of the user's runs still going
subscribe(userId, fn)    call fn for each of the user's events; returns "stop listening"
follow(userId, lastId, signal)
                         one device's stream (below)
```

When a message is saved (`message.completed`), the live events that wrote it are dropped from the in-progress list. So "replies still being written" only ever holds the blocks that aren't finished yet.

**`follow`: one device's stream**, an async generator:

```
1. subscribe                     start collecting new events in a waiting list
2. after(lastId)                 the saved events it missed (skipped on a first connect)
3. liveSoFar()                   blocks still being written, from their START
   (it listens first, then reads what was missed, and skips ids it has already sent: no event is lost or doubled)
4. yield 2, then 3
5. loop: yield the next waiting event, or sleep until one arrives or the connection closes
6. finally: stop listening
```

**The route**, [`routes/stream.ts`](../apps/server/src/routes/stream.ts):

```
GET /api/stream                       Authorization: Bearer …   (Last-Event-ID: 41 when reconnecting)

streamSSE(…)
  for await (event of core.events.follow(userId, lastId, closed))
    writeSSE({ id: "42", data: {"type":"run.queued",…} })        saved: with its id
    writeSSE({ data: {"type":"TEXT_MESSAGE_CONTENT",…} })        live: no id
  every 20 s: ": keep-alive"   so proxies don't cut an idle connection
  connection closed → follow stops → stop listening. Runs keep going.
```

### The ideas in there

**Server-Sent Events.** A normal HTTP response that never ends: the server keeps writing `data: …` blocks into it. It's one direction (server → app), which is all a stream needs; sending and Stop are ordinary `POST`s. Each block can carry an `id:`. The app remembers the last one and sends it back as `Last-Event-ID` when it reconnects, so it never misses anything.

**Listen first, then catch up.** If the stream read the missed events first and subscribed second, an event saved in between would be lost. `follow` subscribes first, then reads; and because Node runs one piece of code at a time and those steps don't `await`, nothing can happen in between.

**Save first, then push.** An event reaches the apps only after it's in the database. Inside `enqueue`'s transaction, events are only *stored*; they're *published* once the transaction is committed, so no device ever hears about something that was rolled back.

**Mid-reply reconnects don't double the text.** The AG-UI client appends every `CONTENT` delta to its message. If a reconnecting device got a finished block's saved message *and* its deltas, the text would appear twice. So a block's live events are dropped the moment its message is saved: a reconnect gets finished blocks as saved messages, and unfinished ones from their `START`.

**A first connect starts from now.** Without `Last-Event-ID` the stream sends nothing old: each chat's history comes from `GET /api/chats/:id/messages`. For the app (3.6): open the stream first, then load the history, and skip a message you already have (messages have ids). When reconnecting mid-reply, drop any half-built message first; the stream sends it again from its start.

**One broken device doesn't stop the others.** A listener that throws is skipped; the rest still get the event.

**In memory, for now.** Listeners and in-progress replies live in this server process. When runners move to their own processes (Phase 9), the push goes through Redis; `follow` and the route stay the same.

### Tests
- [`packages/core/test/events.test.ts`](../packages/core/test/events.test.ts): pushes saved and live events to the user's listeners in order; **never to another user**; stops when you stop listening; keeps going when one listener breaks; remembers blocks still being written and forgets each once it's saved; following sends what you missed, then what's being written, then everything new; stops when the connection closes.
- [`apps/server/test/stream.test.ts`](../apps/server/test/stream.test.ts): needs a signed-in user; streams your events as they happen, each saved one with its SSE id; catches a reconnecting device up from `Last-Event-ID`; **only ever streams your own events**.

Also checked over a real HTTP connection: `200`, `content-type: text/event-stream`, and a clean disconnect.

### How it fits
Nothing writes live events yet. In 3.5 the runner calls `events.live` with each AG-UI event from `PiRuntime`, `events.save` with each finished message, and `events.endLive` when the run ends. In 3.6 the app reads this stream and feeds it to the chat thread.

### What's next
**3.5:** the runner. It takes queued runs, builds what the model sees, runs `PiRuntime`, sends its events to the log, sets the run's status, and handles Stop. **First real reply.**

---

## 3.5 — Runner

### What it does
Agents answer. Send a message and the runner picks up its queued run, gives the model the agent's instructions and the chat so far, streams the reply to your devices, saves each finished message, and marks the run completed. Stop cuts a reply off and keeps what was written. A failing model fails just that run, with the reason. After a restart, runs that were cut off are marked failed and waiting ones start.

### How it works

**[`Runner`](../packages/core/src/chat/runner.ts)**, as `core.runner`:

```
send(userId, chatId, text, clientMessageId)     POST /api/chats/:id/messages → 202 + the run
  runs.enqueue(...)  → wake()

wake()                    nothing polls: sending calls it, and every run that ends calls it
  for each run in runs.nextToStart():          one per chat, many chats at once
    runs.markRunning(run)                      right away, so it can't start twice
    new AbortController, remembered by run id
    execute(run)                               not awaited: each run goes on by itself

execute(run)
  agent   = agents.get(...)
  history = events.messages(chatId, up to this run)
  input   = buildRunInput(userId, agent, history)     no model → "Researcher has no model yet"
  for await (event of runtime.run(input, signal)):
    message.completed      → events.save   (saved, then pushed)
    finished               → remember its stopReason
    any AG-UI event        → events.live   (pushed, kept while the run goes on)
  runs.finish(completed | cancelled)
  on error:  runs.finish(failed, error: "Overloaded")        or cancelled, if it was stopped
  finally:   abort the signal, events.endLive, forget the controller, wake()

cancel(userId, runId)     POST /api/runs/:id/cancel → 204
  queued   → finish(cancelled): it never starts
  running  → abort its controller → pi → the model request; what was written is saved
  finished → nothing

start()                   once, when the server starts (apps/server/src/index.ts)
  runs.failInterrupted()  "running" runs from before → interrupted: "The server restarted…" (since 3.7 they go on)
  wake()                  the waiting ones start
```

**[`buildRunInput`](../packages/core/src/chat/context.ts)**: the agent's model, its instructions as the system prompt, and the history.

### The ideas in there

**Nothing polls.** The runner never checks the database on a timer. There are only two moments a run can start: a message arrives, or a run ends (freeing its chat). Both call `wake()`.

**Fire and forget, safely.** `execute()` isn't awaited, so `send()` returns at once and runs go on side by side. `execute()` catches its own errors; a `.catch` on the call is only a last net, because an unhandled promise rejection would crash Node.

**One run per chat, decided by the database.** `wake()` marks each run `running` in one step that only succeeds if the run was still queued and its chat was free, so the same run can't be started twice, and a second run of a busy chat stays queued.

**Messages are ordered by run, not by when they were saved.** If you send "two" while "one" is still being answered, "two" is saved first. Read in save order, the chat would be `one, two, First answer`, and run 2's history would end with the agent's reply, leaving nothing to answer. So [`events.messages`](../packages/core/src/chat/event-log.ts) orders by **run, then event**: each run's messages stay together, runs in the order they were queued (run ids are UUIDv7, which sort by creation time). The chat reads `one, First answer, two, Second answer`, and a run's history stops at its own run (`upToRunId`): never a message still waiting after it. Found by a test, fixed here.

**`finally` cleans up, whatever happened.** Completed, failed, stopped, or something unexpected (say, the chat was deleted mid-run): the model request is aborted if it's still going, the run's live events are dropped, and the next waiting run starts.

**Restarts.** A run's model request lives in the server process. If the process dies, the request dies with it, so at startup any run still marked `running` is marked failed with a clear reason. What it had finished is saved. Resuming long runs after a restart comes with workers and leases (Phase 9). Since [3.7](#37--keeps-going) the chat then goes on by itself.

**No memory in the context yet.** The agent's memory documents join in Phase 4, with the tools to open them: a list of documents it couldn't read would only confuse it.

### Tests
- [`packages/core/test/runner.test.ts`](../packages/core/test/runner.test.ts), against pi's fake model: streams the reply live, saves it, completes the run; gives the model the instructions and the whole chat; **answers one message at a time per chat, in order** (and the second turn sees `one, First answer, two`); works on different chats at the same time; Stop mid-reply keeps what was written; Stop on a waiting message cancels it before it starts; only the owner can stop a run; a model error fails the run with its reason and the next message still runs; a clear error when the agent has no model; after a restart, cut-off runs fail and waiting ones are answered. Run repeatedly to check they're stable.
- [`apps/server/test/runs.test.ts`](../apps/server/test/runs.test.ts): sending answers 202 with the run (without its owner) and the message is in the chat; an empty message is refused; only the owner can stop a run or send to a chat.

### How it fits
The whole loop now runs on the server: `POST` a message → it's queued and saved → the runner answers → AG-UI events stream to every device on `/api/stream` → the reply is saved → the run ends. 3.6 puts a screen on it.

### What's next
**3.6:** the chat UI. The app reads `/api/stream`, builds the thread from AG-UI events with live text and thinking, sends messages, and has a Stop button.


---

## 3.6 — Chat UI

### What it does
You can talk to your agents. Opening an agent shows its chats; the first message starts a new one. Replies stream in live with their thinking, on every device you're signed in on. Stop cuts a reply off. A message sent while the agent is answering waits, dimmed, below that answer. Agent cards and chats say "Working…" while a reply is being written. The agent's old page is now its settings (`#/agents/<id>/settings`).

**How the live part works, line by line: [live-updates.md](live-updates.md).**

### How it works

```
LiveProvider (lib/live.tsx)           one GET /api/stream per device, while signed in
  LiveStream.follow                   fetch + SSE parsing, reconnects with Last-Event-ID
  keep                                replies still being written, per run (for chats opened mid-reply)
  run.* events                        refetch the chat list and "Working…" (["runs","active"])

useChatThread(chatId)                 screens/chat/use-chat-thread.ts
  loadChat                            history + active runs → liveSoFar → events that came meanwhile
  handle(event)
    message.completed  → applyMessage     your message, or a finished block
    run.queued         → your message dimmed
    run.started        → RUN_STARTED      the turn opens
    run.finished       → RUN_FINISHED | RUN_ERROR
    AG-UI live events  → apply            word by word, into its block by id

ChatPage                              chat list | <AgentThread> (Opaline)
```

On the server: [`events.messages`](../packages/core/src/chat/event-log.ts) adds `metadata.runId` to each message (so a reply's blocks group into one turn), and `GET /api/runs/active` lists runs still queued or running. [`PiRuntime`](../packages/core/src/runtime/pi-runtime.ts) now asks models that can think to think (medium effort): pi leaves thinking off unless told.

In Opaline: `thread/ag-ui.ts`, pure functions from AG-UI events and messages to the thread's messages (`applyAGUIEvent`, `applyAGUIMessage`, `messagesFromAGUI`, `useAGUIThread`). The thread components know nothing about where data comes from.

### The ideas in there

**Sending doesn't draw anything.** `send` only POSTs. Your message appears when its `message.completed` comes back down the stream, the same way it appears on your other devices.

**Everything lands by id**, so loading the history and catching up on events can overlap without anything showing twice.

**Lists refresh, threads apply.** Things that change rarely (chat list, "Working…") just refetch on an event. The thread, which changes many times a second, applies each event to its state.

### Tests
- Opaline `test/ag-ui.test.ts`: a streamed run becomes one turn of thinking + text; mixed deltas find their blocks; the host's run id places events; errors; tool calls from streamed arguments; a new turn goes above waiting messages; saved messages settle streamed ones without duplicates; a saved chat becomes finished turns, grouped by run.
- [`packages/core/test/runs.test.ts`](../packages/core/test/runs.test.ts): unfinished runs are listed, per user; messages carry their run id.
- [`apps/server/test/runs.test.ts`](../apps/server/test/runs.test.ts): `GET /api/runs/active` lists only your own.
- By hand, with a real model: live text and thinking, a second message while answering.

### How it fits
Phase 3 is complete: an agent has chats, answers in them with the model, streams to every device, and survives Stop, reconnects and restarts.

### What's next
**Phase 4:** memory and tools. The agent reads and writes its memory documents, and tool calls stream into the thread (the adapter already draws them).

---

## 3.7 — Keeps going

### What it does
Four things used to end an agent's work or get in its way. Now:

| What happens | What the agent does |
|---|---|
| The server restarts mid-reply | goes on from what was saved, by itself |
| The model is busy or the network drops | asks again after 2, 8 and 20 seconds; still busy, goes on a minute later |
| The chat gets too long for the model | reads a summary of the older part |
| You write while it works | reads it at its next step, or when it's done: your choice |

### How it works: going on
A run that was `running` when the server stopped has nobody working on it. At startup [`RunService.failInterrupted`](../packages/core/src/chat/run-service.ts) ends it with the stop reason `interrupted`, and the [runner](../packages/core/src/chat/runner.ts) starts a new run in the same chat **without a message of yours**. [`context.ts`](../packages/core/src/chat/context.ts) adds a note only the model sees: carry on from where it stopped.

```
run A   running ──✗ restart ──▶ failed, "interrupted"
run B                           queued ──▶ running ──▶ completed
```

After three in a row it stops trying: a chat that takes the server down must not do it for ever.

**A tool can run twice.** If the server dies between a tool's work and saving its result, the model doesn't know the tool ran. It's told it was cut off, and can look before repeating.

**One server picks up the work.** With `DATABASE_URL`, a new server can start while the old one still finishes. [`holdLock`](../packages/db/src/lock.ts) makes it wait until the old one is gone; until then those runs are alive.

### How it works: a busy model
[`retry.ts`](../packages/core/src/runtime/retry.ts) wraps every model request. It only asks again when nothing of the reply has shown yet, and only for errors that pass (overloaded, rate limits, a dropped connection), never for a wrong key or an empty account. When it gives up, the run ends `interrupted` and a **job** goes on with it a minute later.

Jobs ([`jobs.ts`](../packages/core/src/jobs/jobs.ts)) are work due later, kept by pg-boss in our own Postgres, so they survive a restart too. There's one kind today, `go-on`, with the chat as its key. A job checks that there's still something to do, so running twice does no harm.

### How it works: long chats
[`compaction.ts`](../packages/core/src/chat/compaction.ts) runs before each turn. When the history passes about 300,000 characters (less for a model with a small context), it has the agent's own model summarize the older runs, and saves that in `chat_summary`. The next turn sends summary + recent runs. The next summary includes the last one, so nothing is read twice. **You always see the whole chat**: only what the model reads is shorter.

### How it works: writing while it works
A message to a busy agent goes in `queued_message`, not in the chat ([`message-queue.ts`](../packages/core/src/chat/message-queue.ts)). It's in the chat once the agent has read it, in one transaction, so it's never in both or neither.

- **Next step** (`steer`): if the model is writing, the reply is cut ([`steer-cut.ts`](../packages/core/src/runtime/steer-cut.ts)) and it answers your message instead. If a tool is running, the tool finishes first. Same run.
- **After this** (`follow_up`): gets a run of its own when this one ends.

Until then you can edit it, take it back, or send a follow-up now. **Stop** puts whatever is still waiting back in the composer.

On the stream there are two new events, neither of them saved: `chat.queue` (what's waiting, the whole list each time) and AG-UI's `CUSTOM` `steer.cut` (the ids of the blocks that were cut, which the apps drop).

```
POST   /api/chats/:id/messages       { text, clientMessageId, delivery? } → 202 { run } or { queued }
GET    /api/chats/:id/queue
PATCH  /api/chats/:id/queue/:message { text?, delivery? }
DELETE /api/chats/:id/queue/:message
POST   /api/runs/:id/cancel          → { takenBack }
```

### On screen
[`WaitingMessages.tsx`](../packages/client/src/screens/chat/WaitingMessages.tsx) shows them inside the composer. When a message steers, the turn above it ends and the reply goes on below ([`ag-ui.ts`](../packages/ui/src/thread/ag-ui.ts)). A cut-off reply shows a quiet line, not an error. The [live stream](../packages/client/src/lib/live.tsx) also reconnects when nothing, not even a keep-alive, has come for 45 seconds.

### Tests
`runner`, `message-queue`, `compaction`, `retry` and `jobs` in [`packages/core/test`](../packages/core/test); the API in [`apps/server/test/runs.test.ts`](../apps/server/test/runs.test.ts); the split turn in [`packages/ui/test/ag-ui.test.ts`](../packages/ui/test/ag-ui.test.ts).
