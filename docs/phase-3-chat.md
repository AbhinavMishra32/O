# Phase 3 — Chat

**Status:** 🚧 in progress · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-3--chat)

After this phase you can talk to any of your agents. The reply streams in word by word, thinking shows live, Stop works, and closing the app mid-reply loses nothing.

| # | Substep | What |
|---|---|---|
| 3.0 | [Skeleton](#30--skeleton) | every type and interface in its file, and how they connect |
| 3.1 | Runtime | `PiRuntime`: one turn through pi, our events out |
| 3.2 | Chats | `chat` table, `ChatService`, routes |
| 3.3 | Runs & events | `run` + `event` tables, queueing, the saved log |
| 3.4 | Live stream | live deltas, `GET /api/stream` (SSE), reconnects |
| 3.5 | Runner | runs the queue: context → pi → events → status, Stop. **First real reply.** |
| 3.6 | Chat UI | chat list, thread, live text and thinking, Stop |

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

  DB[("SQLite<br/>chat · run · event")]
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
  Runner --> MemoryService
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
      <<union>>
      UserMessage
      AssistantMessage
    }
    class AssistantMessage {
      id
      content: TextBlock or ThinkingBlock
      provider
      model
    }
    class SavedEvent {
      id: number, only goes up
      chatId
      runId
      message.completed
      run.queued / started / finished
    }
    class LiveEvent {
      chatId
      runId
      message.started
      text.delta
      thinking.delta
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
    Pi-->>Runner: text.delta / thinking.delta
    Runner->>Log: live(delta)
    Log-->>App: SSE (live, no id)
  end
  Pi-->>Runner: message.completed, finished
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
| [`packages/protocol/src/messages.ts`](../packages/protocol/src/messages.ts) | `Message`: your messages and the agent's replies, as content blocks | 3.0 ✅ |
| [`packages/protocol/src/chats.ts`](../packages/protocol/src/chats.ts) | `ChatInfo`, `RunInfo`, `RunStatus`, `StopReason`, `SendMessageRequest` | 3.0 ✅ |
| [`packages/protocol/src/events.ts`](../packages/protocol/src/events.ts) | `SavedEvent`, `LiveEvent`, `StreamEvent` | 3.0 ✅ |
| [`core/src/runtime/agent-runtime.ts`](../packages/core/src/runtime/agent-runtime.ts) | `AgentRuntime`, `RunInput`, `RuntimeEvent`: swap point #1 | 3.0 ✅ |
| [`core/src/runtime/pi-runtime.ts`](../packages/core/src/runtime/pi-runtime.ts) | `PiRuntime`: the only file that knows pi's agent | 3.1 |
| [`core/src/chat/chat-service.ts`](../packages/core/src/chat/chat-service.ts) | `ChatService`: create, list, rename, delete, messages | 3.2 |
| [`core/src/chat/run-service.ts`](../packages/core/src/chat/run-service.ts) | `RunService`: the run table is the queue | 3.3 |
| [`core/src/chat/event-log.ts`](../packages/core/src/chat/event-log.ts) | `EventLog`: save then push; live deltas; reconnects | 3.3 / 3.4 |
| [`core/src/chat/context.ts`](../packages/core/src/chat/context.ts) | `buildRunInput()`: what the model sees | 3.5 |
| [`core/src/chat/runner.ts`](../packages/core/src/chat/runner.ts) | `Runner`: send, cancel, run the queue | 3.5 |
| [`apps/server/src/routes/chats.ts`](../apps/server/src/routes/chats.ts) | chat and message routes | 3.2 / 3.5 |
| [`apps/server/src/routes/runs.ts`](../apps/server/src/routes/runs.ts) | `POST /api/runs/:id/cancel` | 3.5 |
| [`apps/server/src/routes/stream.ts`](../apps/server/src/routes/stream.ts) | `GET /api/stream` (SSE) | 3.4 |

Every file's header comment says what it **uses**, what **uses it**, and in which substep it's **built**.

### Why it's shaped like this

- **Four services, not seven.** The plan had a separate event log and live bus; they're one `EventLog` because saving and pushing must always happen together, in that order. The queue is the `run` table itself (`RunService.nextToStart`), not a separate inbox.
- **`RunService` stores, `Runner` runs.** Reading and writing runs is plain database work and easy to test. Running them (AbortControllers, pi, timing) is the runner's. Routes only ever call `runner.send` and `runner.cancel`.
- **The runtime is an interface with one method.** `run(input, signal)` returns an async iterable of events: the same shape as pi's `agentLoop`, Letta's `stream()` and OpenAI's streamed result. A `for await` loop in the runner reads it.
- **Protocol types are shared, not copied.** The client will import `@app/protocol` too (3.6), so a change to an event's shape breaks the build on both sides instead of silently at runtime.
- **Left out on purpose:** tools (Phase 4), thinking level and agent versions (when needed), runner leases and Redis (Phase 9, when runners move to their own processes). At startup, a run left `running` by a crash is simply marked failed.

### What's next
**3.1:** `PiRuntime`, the first stub to become real: upgrade pi, run one turn, turn pi's events into ours, tested against a fake model.
