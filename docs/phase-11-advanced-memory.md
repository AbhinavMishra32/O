# Phase 11 — Advanced memory

**Status:** 📝 designed, not started · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-11--advanced-memory) · **The full design:** [memory-architecture.md](memory-architecture.md) · **Builds on:** [Phase 4](phase-4-memory.md) (tools, the memory contract, Markdown documents)

Phase 4 gave agents Markdown memory behind a contract built for more. This phase adds the rest of the architecture on that same contract: search over every conversation, background learning, episodes, a temporal graph, Dreaming, lessons and skills, and other memory systems as parts. Every part is measured on the BEAM dev slice as it lands ([evals.md](evals.md)).

| # | Substep | What | BEAM check |
|---|---|---|---|
| 11.0 | [Skeleton](#110--skeleton) | the new parts, the worker, O's side of `Journal` and `MemoryModel` | — |
| 11.1 | BEAM in the harness | BEAM imported as ordinary chats, the dev slice, baselines | none, long context, documents only |
| 11.2 | Conversation recall | search over the event table | conversation only (the line to beat) |
| 11.3 | Memory worker | background absorbing; core documents learn by themselves | knowledge update, contradictions |
| 11.4 | Episodes | what happened, as summaries across chats | multi-session, ordering, summaries |
| 11.5 | Temporal graph | Graphiti + Neo4j: facts with a start and an end | temporal reasoning, knowledge update |
| 11.6 | Dreaming | consolidation on a timer | abstention, contradictions |
| 11.7 | Lessons & skills | ReasoningBank lessons, `SKILL.md` | regression only |
| 11.8 | Memory UI, deeper | evidence ("why?"), facts vs guesses, deletion that reaches everything derived | — |
| 11.9 | Other memories | mem0 and past.dev as parts | the controlled comparison |
| 11.10 | Full BEAM | 1M and 10M, 3 trials, every configuration | **the headline** |

---

## The model

```text
 event               →   parts absorb it        →   recall picks what's relevant   →   the turn
 what was said           core documents,            every part that's on,              pinned: in the system prompt
 (the journal,           episodes, graph,           ranked, de-duplicated,             found: next to your message,
  since 3.3)             lessons                    within a token budget              this turn only
```

- **The journal is the `event` table** we already have: every message, in order, owned by a user, with an id that only goes up. Nothing is copied into a second table.
- **A part** is one kind of memory: conversation search, core documents, episodes, the graph, lessons. Each one can be switched on or off. Someone else's memory (mem0, past.dev) is a part too.
- **`Memory`** is the parts that are on. It answers `recall` by asking each of them and combining what they say.
- **The worker** folds new events into the parts in the background, after every run.

---

## How it all connects

### The pieces

Arrows point from the caller to what it calls.

```mermaid
flowchart LR
  subgraph Server["apps/server"]
    MemoryRoute["routes/memory.ts"]
  end

  subgraph Core["packages/core"]
    Runner["chat/runner.ts"]
    Context["chat/context.ts"]
    subgraph Tools["tools/"]
      MemoryTool["memory-tool.ts"]
      SearchTool["memory-search-tool.ts"]
    end
    subgraph CoreMemory["memory/  (O's side)"]
      EventJournal["EventJournal"]
      PiMemoryModel["PiMemoryModel"]
      CreateMemory["createMemory(config)"]
    end
    PiRuntime["runtime/pi-runtime.ts"]
  end

  subgraph MemoryPkg["packages/memory  (swap point #3, released later)"]
    Memory["Memory"]
    Assemble["assemble()"]
    Worker["MemoryWorker"]
    subgraph Parts["parts/"]
      Conversation["conversation"]
      CoreDocs["core-docs"]
      Episodes["episodes"]
      Graph["graph"]
      Lessons["lessons"]
      Mem0["mem0 · past"]
    end
  end

  subgraph Db["packages/db"]
    EventTable[("event + event_search")]
    MemoryTables[("memory tables")]
  end

  Runner --> Memory
  Runner --> Worker
  Runner --> Context
  Runner --> PiRuntime
  PiRuntime --> Tools
  MemoryTool --> CoreDocs
  SearchTool --> Memory
  MemoryRoute --> Memory
  Memory --> Parts
  Memory --> Assemble
  Worker --> Parts
  Worker -. reads through the Journal interface .-> EventJournal
  Conversation -. searches through the Journal interface .-> EventJournal
  CoreDocs -. thinks through the MemoryModel interface .-> PiMemoryModel
  EventJournal --> EventTable
  Parts --> MemoryTables
  Graph --> Graphiti["Graphiti (Python) → Neo4j"]
  CreateMemory --> Memory
```

**The one rule:** `packages/memory` imports only `@app/db` (its tables and the database type). It never imports core, pi or anything HTTP. What it needs from O, it asks for through two small interfaces that core implements:

| Interface (in `packages/memory`) | What it's for | O's implementation (in `packages/core`) |
|---|---|---|
| `Journal` | read new messages; search old ones | `EventJournal`, over the `event` table |
| `MemoryModel` | the LLM calls memory makes (extracting facts, summarising episodes) | `PiMemoryModel`, through `ModelsService` with the user's default model |

That rule is what lets the memory system ship as its own repo later: replace `@app/db` with its own schema, ship a default journal, done.

### Who owns what

| | `packages/memory` | `packages/core` |
|---|---|---|
| The contract (`MemoryPart`, `Memory`) | ✓ | |
| The parts | ✓ | |
| Ranking, de-duplicating, the token budget (`assemble`) | ✓ | |
| How memory reads in a prompt (`formatPinned`, `formatFound`) | ✓ | |
| Absorbing in the background (`MemoryWorker`) | ✓ | |
| Where messages come from | the `Journal` interface | `EventJournal` |
| Which model memory thinks with | the `MemoryModel` interface | `PiMemoryModel` |
| Which parts are on | | `createMemory(config)` |
| Putting memory into a turn | | `chat/context.ts` |
| The tools the agent uses | | `tools/` |

### The types

The contract (`MemoryPart`, `MemoryItem`, `RecallQuery`, `Memory`, `assemble`, and the `Journal` and `MemoryModel` interfaces) was written in full in [Phase 4](phase-4-memory.md#the-types), for exactly these parts. This phase adds no new contract, only:

```ts
/** packages/memory/src/worker.ts: absorbing in the background. */
export class MemoryWorker {
  constructor(db: DB, journal: Journal, memory: Memory)
  /** At server start: catch every user up. */
  start(): void
  /** New messages for this user: absorb them soon. Never blocks the caller. */
  wake(userId: string): void
  /** Resolves when every part is up to date for this user. The eval harness waits on it. */
  catchUp(userId: string): Promise<void>
}

/** packages/core/src/memory/event-journal.ts */
export class EventJournal implements Journal { constructor(db: DB) }

/** packages/core/src/memory/pi-memory-model.ts */
export class PiMemoryModel implements MemoryModel { constructor(models: ModelsService, settings: SettingsService) }
```

### One message, start to finish

You ask your Assistant agent: *"book the usual place for Friday"*.

1. **Runner** starts the run, as in 3.5.
2. **Recall:** `memory.recall({ userId, agentId }, { text: "book the usual place for Friday", tokenBudget, excludeChatId })`.
3. **Every part that's on answers at once:** conversation search finds the chat where you mentioned Nopa; core documents hand over `USER.md` (pinned); episodes find last month's booking; the graph says *you → LIKES → Nopa*, valid since August.
4. **`assemble`** fuses the four lists by rank, drops the duplicates (the Nopa message and the graph fact share a source event), and stops at the budget.
5. **`context.ts`** builds the turn: instructions + pinned `USER.md` in the system prompt (it rarely changes, so it caches); the found items in a `<memory>` block in front of your message, for this turn only, never saved.
6. **pi runs.** The agent might call `memory_search` to dig deeper, or the memory tool to write "Friday dinners: Nopa" into `USER.md`. Tool calls stream to the app (Phase 4).
7. **The run ends.** Messages were saved as always (3.3). The runner calls `memoryWorker.wake(userId)`.
8. **The worker,** in the background, hands each absorbing part the events after its cursor: core documents update, a new episode is written, the graph gets the new facts. Each cursor moves forward.
9. **Next time, any of your agents** remembers.

### The tables

All in `packages/db/src/schema/memory.ts`, the same shape as every other table: owned by a user, filtered by `userId`.

| Table | What | Built |
|---|---|---|
| `event` *(exists)* | the journal | 3.3 |
| `event_search` | full-text index (Postgres `tsvector`) over message text; kept in step by the database, so deleting a chat removes it from search too | 11.2 |
| `memory_document` *(replaces 2.7's `memory`)* | a core document: `userId`, `agentId` (null = shared by all your agents), `path` (`USER.md`, `PEOPLE/ana.md`), content, version | Phase 4 (4.3) |
| `memory_document_version` | every earlier version: who wrote it (you, the agent, the worker, Dreaming), why, from which events | Phase 4 (4.3) |
| `memory_cursor` | per user and part: the last event id absorbed | 11.3 |
| `episode` + `episode_search` | goal, actions, outcome, lessons, source events | 11.4 |
| `lesson`, `skill` | lessons with their evidence and track record; `SKILL.md` library | 11.7 |
| *(Neo4j, through Graphiti)* | the world graph; Graphiti's `group_id` is the user, always set by our server | 11.5 |

### Shared or private

The user is the boundary; inside it, most memory is shared, so telling one agent is telling all of them.

| Part | What an agent's recall sees |
|---|---|
| conversation | all your chats with any of your agents, except the current one |
| core documents | the shared `USER.md`, `GOALS.md`, `PROJECTS.md`, `PEOPLE/`, plus its own `AGENT.md` |
| episodes | all your agents' episodes |
| graph | your one world graph |
| lessons | its own lessons, plus skills shared with all your agents |

---

## Why it's shaped like this

- **One interface: `MemoryPart`.** Our memory is a set of parts; mem0 or past.dev is also a part. "Documents only", "graph only", "mem0 instead of ours", "ours plus mem0" and "no memory" (the baseline) are all just which parts you pass to `Memory`. No second contract for "providers".
- **The journal is the `event` table.** It already has everything: owner, order, chat, run, time. A second copy would only drift.
- **Background work is a cursor, not a queue.** Event ids only go up, so each part just remembers the last one it absorbed. A restart resumes from the cursor; a part switched on later starts at 0 and back-fills itself; nothing new to deploy. It's the same in-process approach as the Runner, and moves to separate workers with it in Phase 9 (where Inngest can come in).
- **Recall uses no LLM.** Full-text search, documents and graph search are fast and cheap on every turn. Digging deeper is a tool the agent chooses (`memory_search`).
- **Pinned vs found.** Core documents go in the system prompt, which stays stable and caches. What's found for this turn goes next to your message and isn't saved, so it never piles up in the history.
- **Ranks, not scores.** Each part scores differently (full-text rank, graph distance, recency), so `assemble` fuses by position in each list (reciprocal rank fusion). No weights to tune until the BEAM slice shows we need them.
- **Memory never blocks a reply.** If recall fails, the agent answers without memory and the error is logged.
- **Its own package, importing only `@app/db`.** The boundary is enforced from the first line, so it can be released without untangling anything. Its tables still live in `packages/db` like every other table: one shape, one migrations folder.
- **Tools live in core (`core/tools/`), not their own package.** Every tool calls a core service. A package makes sense once something outside core defines tools (MCP connectors, Phase 10).
- **Which parts are on is configuration:** `createCore({ memory: { parts: [...] } })`. The eval harness changes it per run; a per-user switch in the UI can follow if it's wanted.

---

## 11.0 — Skeleton

### What it does

Creates the files below with their header comments and bodies that throw "not built yet". The contract from Phase 4 doesn't change; these are new parts and O's side of the interfaces Phase 4 already declared.

### Where everything lives

```text
packages/memory/src/
  worker.ts                          MemoryWorker                                       built 11.3
  parts/
    conversation.ts                  ConversationPart: recall through Journal.search   built 11.2
    episodes.ts                      EpisodesPart                                       built 11.4
    graph.ts                         GraphPart                                          built 11.5
    graphiti-client.ts               the few Graphiti REST calls we use                 built 11.5
    lessons.ts                       LessonsPart, skills                                built 11.7
    mem0.ts                          Mem0Part                                           built 11.9
    past.ts                          PastPart                                           built 11.9
  (core-docs.ts gains absorb in 11.3 and consolidate in 11.6)

packages/db/src/schema/memory.ts     event_search, memory_cursor, episode, lesson, skill: each in its substep

packages/core/src/
  memory/
    event-journal.ts                 EventJournal implements Journal                    built 11.2
    pi-memory-model.ts               PiMemoryModel implements MemoryModel               built 11.3
    create-memory.ts                 gains the new parts in MemoryConfig                each substep
  tools/
    memory-search-tool.ts            memory_search: recall with a bigger budget         built 11.2
    skill-tools.ts                   skill_list, skill_read                             built 11.7
  chat/
    import.ts                        importConversation: a chat from past messages     built 11.1

apps/evals/benchmarks/beam/          the BEAM adapter and the slice                     built 11.1
```

### What's next

**11.1 BEAM in the harness:** the yardstick comes before the parts it measures.
