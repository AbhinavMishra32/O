# Phase 4 — Tools & memory

**Status:** ✅ done · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-4--tools--memory) · **The full design:** [memory-architecture.md](memory-architecture.md) · **Continued in:** [Phase 11](phase-11-advanced-memory.md)

After this phase agents can use tools, and they remember you in Markdown documents they write themselves: what you prefer, what you're working on, who matters to you. Tell one agent and all of them know. You can read, edit and roll back every document.

**Only one kind of memory gets built here, but the contract is built for all of them.** `MemoryPart`, `Memory`, `assemble` and the `Journal` / `MemoryModel` interfaces are written in full now, for the parts that come in [Phase 11](phase-11-advanced-memory.md) (conversation search, episodes, the graph, lessons, mem0 / past.dev). Phase 11 adds parts; it doesn't reshape anything built here.

| # | Substep | What |
|---|---|---|
| 4.0 | [Skeleton](#40--skeleton) | the whole memory contract, the core-documents part, tools: every type in its file |
| 4.1 | [Tools](#41--tools) | `ToolDef`, tools through pi, tool calls as AG-UI events, saved as messages |
| 4.2 | [Tool words](#42--tool-words) | every call shown in words that change once it's done, streamed from the server |
| 4.3 | [Core documents](#43--core-documents) | `memory_document` + versions, shared and per-agent; replaces 2.7's `memory` table |
| 4.4 | [Memory in the turn](#44--memory-in-the-turn) | the memory tool; `Memory.recall`; documents pinned in the system prompt |
| 4.5 | [Memory UI](#45--memory-ui) | the Memory page: every document, edit, history as diffs, restore, redact, delete |

---

## The model

```text
 you say something   →   the agent decides it's worth keeping   →   memory tool edits a document   →   every later turn, every agent
                         (its instructions + the tool's          USER.md, a new version              has it in its system prompt
                          description tell it when)
```

- **Core documents** are Markdown, kept in the database, versioned. They're small on purpose: the important things, always in the context.
- **Shared or private by path:**

  | Path | Whose | What |
  |---|---|---|
  | `/memories/USER.md` | shared by all your agents | who you are, how you like things |
  | `/memories/GOALS.md` | shared | what you're working towards |
  | `/memories/PROJECTS.md` | shared | what's going on |
  | `/memories/PEOPLE/<name>.md` | shared | the people who matter, read when needed |
  | `/memories/agent/AGENT.md` | this agent only | its own conventions and know-how |
  | `/memories/agent/…` | this agent only | anything else it keeps for itself |

- **Facts and guesses are kept apart** by section, so you (and the agent) can tell them apart at a glance:

  ```md
  # USER.md

  ## Facts
  - Lives in Berlin (since October 2026).

  ## Preferences
  - Short answers. No emoji.

  ## Inferences
  - Probably looking for a new job (fairly sure: mentioned two interviews).

  ## Goals
  - Ship O's memory system.
  ```

- **Every edit is a version:** who made it (you, which agent), when, and why. Nothing is ever lost; you can roll back.
- **The agent writes its memory through a tool**, Anthropic's memory-tool shape (`view`, `create`, `str_replace`, `insert`, `delete`, `rename`), which current models are trained to use well.

---

## How it all connects

### The pieces

Arrows point from the caller to what it calls. Dashed boxes are Phase 11; they plug into the same places.

```mermaid
flowchart LR
  subgraph Server["apps/server"]
    MemoryRoute["routes/memory.ts"]
  end

  subgraph Core["packages/core"]
    Runner["chat/runner.ts"]
    Context["chat/context.ts"]
    PiRuntime["runtime/pi-runtime.ts"]
    PiTools["runtime/pi-tools.ts"]
    subgraph Tools["tools/"]
      ToolDef["tool.ts"]
      MemoryTool["memory-tool.ts"]
    end
    CreateMemory["memory/create-memory.ts"]
  end

  subgraph MemoryPkg["packages/memory  (swap point #3)"]
    Memory["Memory"]
    Assemble["assemble()"]
    Format["formatPinned()"]
    CoreDocs["parts/core-docs.ts"]
    Later["conversation · episodes · graph · lessons · mem0 · past<br/>(Phase 11)"]:::later
  end

  subgraph Db["packages/db"]
    DocTables[("memory_document<br/>memory_document_version")]
  end

  Runner --> Memory
  Runner --> Context
  Runner --> PiRuntime
  PiRuntime --> PiTools
  PiTools --> MemoryTool
  MemoryTool --> CoreDocs
  MemoryRoute --> CoreDocs
  Memory --> CoreDocs
  Memory -.-> Later
  Memory --> Assemble
  Context --> Format
  CoreDocs --> DocTables
  CreateMemory --> Memory

  classDef later stroke-dasharray: 5 5
```

**The one rule:** `packages/memory` imports only `@app/db` (its tables and the database type). It never imports core, pi or anything HTTP. What it will need from O in Phase 11 (messages, LLM calls) is already declared as two interfaces, `Journal` and `MemoryModel`, which O implements then. That boundary is what lets the memory system ship as its own repo, and what lets someone else's memory replace ours.

### Who owns what

| | `packages/memory` | `packages/core` |
|---|---|---|
| The contract (`MemoryPart`, `Memory`, `Journal`, `MemoryModel`) | ✓ | |
| The core-documents part | ✓ | |
| Ranking, de-duplicating, the token budget (`assemble`) | ✓ | |
| How memory reads in a prompt (`formatPinned`, `formatFound`) | ✓ | |
| Which parts are on | | `createMemory(config)` |
| Putting memory into a turn | | `chat/context.ts` |
| The tools | | `tools/` |

### The types

The skeleton: these files, with bodies that throw "not built yet".

**`packages/memory/src/part.ts`**: the contract, complete. Fields Phase 4 doesn't use yet (`asOf`, `validFrom`, `sourceEventIds`, `absorb`…) are there so Phase 11's parts fit without changing it.

```ts
/** Whose memory, and which of their agents is asking. */
export interface Scope {
  userId: string
  agentId: string
}

/** One message from the journal (the event table), as parts that learn from chats see it. Phase 11. */
export interface JournalEntry {
  /** The event's id. Only goes up, so "everything after 41" is the next batch. */
  id: number
  agentId: string
  chatId: string
  runId: string
  role: "user" | "assistant" | "tool"
  text: string
  at: Date
}

export interface RecallQuery {
  /** What to recall for: usually your latest message. */
  text: string
  /** How much memory may go into the turn, in tokens. */
  tokenBudget: number
  /** Leave this chat out: it's already in the agent's context. */
  excludeChatId?: string
  /** "What was true then?" Parts that keep time answer for this date. */
  asOf?: Date
}

export type MemoryKind =
  | "document" | "message" | "fact" | "preference" | "inference" | "goal" | "episode" | "lesson"

/** One thing remembered, with where it came from. */
export interface MemoryItem {
  /** Unique within its part: a document path, an event id, an episode id. */
  id: string
  /** Which part it came from. */
  part: string
  kind: MemoryKind
  text: string
  /** Always in the context (core documents), before anything found. */
  pinned?: boolean
  occurredAt?: Date
  /** When a fact started and stopped being true. `null` = still true. */
  validFrom?: Date
  validTo?: Date | null
  /** For inferences: how sure. 0..1. */
  confidence?: number
  /** The journal events it came from. Empty for what you or the agent wrote directly. */
  sourceEventIds: number[]
}

export type ForgetTarget =
  | { everything: true }
  | { itemId: string }
  | { sourceEventIds: number[] }

/** One kind of memory. Ours, or someone else's behind an adapter. */
export interface MemoryPart {
  name: string
  /**
   * Fold new journal entries in (Phase 11). Called oldest first, at least
   * once per entry, so parts key what they store by event id.
   */
  absorb?(userId: string, entries: JournalEntry[]): Promise<void>
  /** What this part knows that's relevant, best first. */
  recall(scope: Scope, query: RecallQuery): Promise<MemoryItem[]>
  /** Delete, including everything derived from it. */
  forget(scope: Scope, target: ForgetTarget): Promise<void>
  /** Tidy up in the background: merge, flag what's stale (Dreaming, Phase 11). */
  consolidate?(userId: string): Promise<void>
}
```

**`packages/memory/src/journal.ts`** and **`model.ts`**: declared now, implemented by O in Phase 11.

```ts
export interface Journal {
  /** The user's messages after `lastId`, oldest first, at most `limit`. */
  after(userId: string, lastId: number, limit: number): JournalEntry[]
  /** Full-text search over the user's messages, best match first. */
  search(userId: string, search: { text: string; limit: number; excludeChatId?: string }): JournalEntry[]
}

export interface MemoryModel {
  /** One call to the user's memory model. Answers with JSON matching `schema`. */
  generateJson(userId: string, request: { instructions: string; input: string; schema: object }): Promise<unknown>
}
```

**`packages/memory/src/memory.ts`**: the parts that are on, and recall across them.

```ts
/** Each part is optional: leave one out and it's off. */
export interface MemoryParts {
  coreDocs?: CoreDocsPart
  /** Phase 11: conversation, episodes, graph, lessons, and other memory systems (mem0, past.dev). */
  more?: MemoryPart[]
}

export interface Recalled {
  /** Always in the context: the core documents. */
  pinned: MemoryItem[]
  /** Found for this turn, best first, within the budget. Empty until Phase 11. */
  found: MemoryItem[]
  usedTokens: number
}

export class Memory {
  /** Reached directly by the memory tool and the Memory page. */
  readonly coreDocs?: CoreDocsPart

  constructor(parts: MemoryParts)
  /** Every part that's on, in a fixed order. */
  all(): MemoryPart[]
  /** Asks every part at once, then assemble() combines them. */
  recall(scope: Scope, query: RecallQuery): Promise<Recalled>
  /** Every part forgets. */
  forget(scope: Scope, target: ForgetTarget): Promise<void>
}
```

**`packages/memory/src/assemble.ts`** and **`format.ts`**

```ts
/** Combines each part's best-first list: pinned first, then fuse by rank, drop duplicates, fit the budget. */
export function assemble(lists: MemoryItem[][], tokenBudget: number): Recalled
/** About 4 characters per token. Close enough for a budget. */
export function estimateTokens(text: string): number

/** The pinned documents, as they read in the system prompt. */
export function formatPinned(items: MemoryItem[]): string
/** What was found, as it reads next to your message (Phase 11). Facts and guesses marked apart. */
export function formatFound(items: MemoryItem[]): string
```

**`packages/memory/src/parts/core-docs.ts`**: the one part built in this phase.

```ts
export interface DocumentSummary {
  path: string          // "/memories/USER.md"
  shared: boolean
  version: number
  bytes: number
  updatedAt: Date
}

export interface DocumentVersion {
  version: number
  content: string
  /** "you", or the agent that wrote it. */
  author: string
  reason: string
  createdAt: Date
}

export class CoreDocsPart implements MemoryPart {
  name = "coreDocs"
  constructor(db: DB)

  // MemoryPart: the shared documents and this agent's AGENT.md, pinned.
  recall(scope: Scope, query: RecallQuery): Promise<MemoryItem[]>
  forget(scope: Scope, target: ForgetTarget): Promise<void>

  // What the memory tool and the Memory page call. Every write is a new version.
  list(scope: Scope): DocumentSummary[]
  view(scope: Scope, path: string): { content: string; version: number }
  create(scope: Scope, path: string, content: string, author: string): void
  strReplace(scope: Scope, path: string, oldText: string, newText: string, author: string): void
  insert(scope: Scope, path: string, line: number, text: string, author: string): void
  delete(scope: Scope, path: string, author: string): void
  rename(scope: Scope, from: string, to: string, author: string): void
  /** You, editing in the app: refused if someone wrote a newer version meanwhile. */
  replace(scope: Scope, path: string, content: string, expectedVersion: number): void
  history(scope: Scope, path: string): DocumentVersion[]
  restore(scope: Scope, path: string, version: number): void
}
```

**`packages/core/src/tools/tool.ts`**

```ts
/** Who's calling: tools only ever reach their own user's things. */
export interface ToolContext {
  userId: string
  agentId: string
  chatId: string
  runId: string
  signal: AbortSignal
}

export interface ToolResult {
  text: string
  isError?: boolean
}

/** How risky a tool is. Sentinel (Phase 7) decides by it. */
export type ToolRisk = "read" | "write" | "outbound" | "destructive"

export interface ToolDef<Args> {
  name: string
  /** What the model reads to decide when to use it. */
  description: string
  /** The arguments, as a TypeBox schema. */
  params: TSchema
  risk: ToolRisk
  run(args: Args, context: ToolContext): Promise<ToolResult>
}
```

**`packages/core/src/runtime/agent-runtime.ts`** gains two fields:

```ts
export interface RunInput {
  userId: string
  provider: string
  model: string
  /** The agent's instructions, then its pinned memory. */
  systemPrompt: string
  /** The chat so far. From Phase 11, your latest message carries what memory found, for this turn only. */
  history: Message[]
  /** What the agent can do this turn. */
  tools: ToolDef<unknown>[]
  /** Handed to every tool call, plus the run's signal. */
  toolContext: Omit<ToolContext, "signal">
}
```

### One message, start to finish

You tell your Assistant agent: *"from now on, keep answers short"*.

1. **Runner** starts the run, as in 3.5.
2. **Recall:** `memory.recall({ userId, agentId }, { text, tokenBudget, excludeChatId })`. Today only the core-documents part answers: `USER.md`, `GOALS.md`, `PROJECTS.md` and the agent's `AGENT.md`, pinned. (In Phase 11 more parts answer here, and `found` fills up; nothing else changes.)
3. **`context.ts`** builds the turn: instructions, then `formatPinned(pinned)` in the system prompt. Documents that don't fit the budget (and `PEOPLE/`) are listed by name, for the agent to `view` when it needs them. Tools: the memory tool.
4. **pi runs.** The agent calls the memory tool: `str_replace` in `/memories/USER.md`, adding "Short answers" under *Preferences*. The tool call streams to the app as words, "Updating USER.md" then "Updated USER.md" (4.1, 4.2), and is saved as messages.
5. **`CoreDocsPart.strReplace`** writes version 7 of `USER.md` in one transaction: the new content, and the old version kept with author "Assistant" and the reason.
6. **Next turn, with any of your agents,** `USER.md` v7 is in the system prompt. Your Researcher answers short too.
7. **On the Memory page** you see the change, who made it, and can roll it back.

### The tables

In `packages/db/src/schema/memory.ts`, the same shape as every other table: owned by a user, every query filtered by `userId`.

| Table | What | Built |
|---|---|---|
| `memory_document` *(replaces 2.7's `memory`)* | `userId`, `agentId` (null = shared by all your agents), `path`, `content`, `version`, `deletedAt`, `updatedAt` | 4.3 |
| `memory_document_version` | every change: `version`, `operation`, `path`, `content` (create only) or `patch` (a diff), `agentId` (null = you), `runId`, `reason`, `createdAt` | 4.3 |

2.7's documents move into each agent's private folder (`/memories/agent/…`) in the migration, so nothing anyone wrote is lost.

---

## Why it's shaped like this

- **The full contract now, one part now.** Every interface Phase 11 needs exists from 4.0, so Phase 11 only adds parts. Fields nobody fills yet (`asOf`, `sourceEventIds`, `absorb`) cost nothing and save a reshaping later.
- **One interface, `MemoryPart`.** Our memory is a set of parts; mem0 or past.dev will be a part too. Which parts are on is configuration (`createCore({ memory: { parts } })`), so "documents only" today and "everything" later is the same code.
- **Markdown documents first** because they're the memory the agent uses on every turn, you can read and fix them, and they're the same model as Anthropic's memory tool, Managed Agents memory stores and Letta's memory blocks: tools models already know.
- **Shared by default.** The user is the boundary. Telling one agent is telling all of them; only `/memories/agent/` is private.
- **Pinned in the system prompt.** It rarely changes, so it caches, and the agent doesn't have to remember to look. A budget keeps it small; what doesn't fit is listed by name.
- **Versions, not overwrites.** Agents will write wrong things sometimes. Every version is kept, with who and why, and you can roll back. Your edits in the app carry the version you started from, so they never silently overwrite an agent's newer one.
- **Memory never blocks a reply.** If recall fails, the agent answers without memory and the error is logged.
- **Its own package, importing only `@app/db`.** Enforced from the first line, so it can be released (and replaced) without untangling anything. Its tables still live in `packages/db` like every other table: one shape, one migrations folder.
- **Tools live in core (`core/tools/`).** Every tool calls a core service. A package makes sense once something outside core defines tools (MCP connectors, Phase 10).

---

## 4.0 — Skeleton

### What it does

Creates every file below with its header comment, its types, and bodies that throw "not built yet". Nothing changes for the app: `createCore` and 2.7's memory documents stay as they are until 4.3 and 4.4. Typecheck and the existing tests still pass.

### Where everything lives

```text
packages/memory/                     (new) swap point #3
  package.json                       depends on @app/db and drizzle-orm only
  src/
    index.ts                         exports
    part.ts                          Scope, JournalEntry, RecallQuery, MemoryItem, ForgetTarget, MemoryPart
    journal.ts                       Journal: declared now, O implements it in Phase 11
    model.ts                         MemoryModel: declared now, O implements it in Phase 11
    memory.ts                        Memory, MemoryParts, Recalled                      built 4.4
    assemble.ts                      assemble, estimateTokens                           built 4.4
    format.ts                        formatPinned (4.4), formatFound (Phase 11)
    parts/
      core-docs.ts                   CoreDocsPart                                       built 4.3

packages/db/src/schema/memory.ts     memory_document, memory_document_version          built 4.3

packages/core/src/
  memory/
    create-memory.ts                 MemoryConfig, createMemory: which parts are on     built 4.4
  tools/
    tool.ts                          ToolDef, ToolContext, ToolResult, ToolRisk         built 4.1
    memory-tool.ts                   memory: view, create, str_replace, insert, delete, rename   built 4.4
  runtime/
    pi-tools.ts                      our ToolDef → pi's AgentTool                       built 4.1
```

Changed, not new: `runtime/agent-runtime.ts` and `pi-runtime.ts` (tools, 4.1), `protocol` (tool messages and `TOOL_CALL_*` events, 4.1), `chat/context.ts` and `chat/runner.ts` (memory in the turn, 4.4), `index.ts` (wiring, 4.4), `agents/memory.ts` (folded into the core-documents part, 4.3), server `routes/memory.ts` and the client's Memory card → Memory page (4.5).

### What's next

**4.1 Tools:** the agent can call tools. The memory tool (4.4) is the first one.

---

## 4.1 — Tools

### What it does

(The deep version, every step and every file: [tools.md](tools.md).)

Agents can call tools. The model asks for one, pi runs it, the result goes back to the model, and the model carries on, as many times as it needs within one turn. Every call streams to the app as it's written and is saved in the chat like any other message. No agent has a tool yet: the first one, the memory tool, arrives in 4.4. So nothing changes in the app today; the tests prove the whole path.

### How it works

The runner hands each turn its tools ([chat/context.ts](../packages/core/src/chat/context.ts)): the list from the Runner's constructor (empty for now) and the run's place, `{ userId, agentId, chatId, runId }`.

[runtime/pi-tools.ts](../packages/core/src/runtime/pi-tools.ts) turns each of our `ToolDef`s into pi's `AgentTool`: `run(args, context)` becomes `execute(toolCallId, args, signal)`, and `{ text, isError }` becomes pi's result. pi validates the model's arguments against the TypeBox schema before calling it.

[runtime/pi-runtime.ts](../packages/core/src/runtime/pi-runtime.ts) translates. Say the model calls `clock`, then answers:

```text
pi toolcall_start  (index 0)  → TOOL_CALL_START  { toolCallId: t1, toolCallName: "clock", parentMessageId: a1 }
pi toolcall_delta  (index 0)  → TOOL_CALL_ARGS   { toolCallId: t1, delta: "{}" }
pi toolcall_end    (index 0)  → TOOL_CALL_END    { toolCallId: t1 }
                                message.completed  { id: a1, role: "assistant", toolCalls: [t1: clock {}] }
pi runs clock                 → message.completed  { role: "tool", toolCallId: t1, content: "It's 9:00." }
pi text_start …    (next reply) TEXT_MESSAGE_START … message.completed { role: "assistant", content: "It's nine." }
```

The Runner needed no new code for this: it already saves every `message.completed` and pushes every live event.

**Saved replaces live, for tool calls too** ([chat/event-log.ts](../packages/core/src/chat/event-log.ts)). Text deltas name their message; a tool call's events name the call. So when an assistant message with `toolCalls` is saved, the event log drops the live `TOOL_CALL_*` events of those calls, and a device that reconnects gets the saved call, not a replay of its pieces.

**History goes back to pi in pi's shape.** AG-UI keeps a tool call as an assistant message of its own; pi wants one assistant message per model reply, with the call inside, then a `toolResult` naming the tool. `toPiMessages` joins them back, and looks up each result's tool name from its call.

### The ideas in there

- **A tool call is a message of its own.** It's what AG-UI does with every block, and it's what lets the thread draw a call as soon as it starts, then settle it when it's saved.
- **A tool that throws is just an error the model reads.** pi catches it and tells the model (`isError`); the turn goes on, and the model can try something else. Only the model failing fails a run.
- **Every call needs an answer.** Providers refuse a history with a tool call that has no result. Stop (or a crash) can leave one, so `answerUnfinishedToolCalls` adds a result saying it was stopped. A call cut off while its arguments were still streaming is never saved at all: half the arguments aren't a call.
- **Our tool results are text.** AG-UI allows a list of parts; `@app/protocol` narrows `ToolMessage.content` to a string, which is what we produce and what Opaline's thread draws.
- **Tools can't reach other users' things,** because every call carries the run's `userId` and `agentId` from the server, never from the model.

### Tests

- `pi-runtime.test.ts`: a tool runs with the model's arguments and the run's place; the call streams by its id and is saved, then its result, then the answer · a failing tool becomes an error the model sees, and the turn goes on · earlier calls and results go back to the model in one reply, with the tool's name · a call stopped before it ran gets an answer.
- `events.test.ts`: a saved tool call replaces its live events.
- `runner.test.ts`: through the real runner, the call and its result end up in the chat's messages.

### How it fits

Uses the Runner, event log and PiRuntime from Phase 3 unchanged in shape. The memory tool (4.4) is the first `ToolDef`; Sentinel (Phase 7) will check every call by its `risk` before `run`.

### What's next

**4.2 Tool words:** every call shown in words that change once it's done.

---

## 4.2 — Tool words

### What it does

(The deep version: [tools.md §7a](tools.md#7a-a-calls-words).)

Every tool call is shown in words that change tense, like Codex and Claude Code: "Finding your chat model files" while it runs, "Found your chat model files" once it worked. The words appear as the model writes them, letter by letter, before the rest of the call. They're made on the server; the app only shows them.

### How it works

**Who writes the words.** A tool that always does the same kind of thing writes them itself from its arguments: `ToolDef.activity(args)` → `{ activity, activityDone }` ([tools/tool.ts](../packages/core/src/tools/tool.ts)). Any other tool (a shell, a browser, a REPL) leaves them to the model: [runtime/pi-tools.ts](../packages/core/src/runtime/pi-tools.ts) puts two optional arguments, `activity` and `activity_done`, first in its schema, and takes them out again before `run`.

**Streaming them.** [runtime/pi-tool-calls.ts](../packages/core/src/runtime/pi-tool-calls.ts) keeps the call's arguments as they arrive and reads them with pi's parser for unfinished JSON. Each time `activity` grows, it sends AG-UI `CUSTOM` `tool.activity` `{ toolCallId, activity }` (AG-UI has no title field for a call):

```text
TOOL_CALL_START t1
CUSTOM tool.activity  { activity: "",     labelKeys: ["activity", "activity_done"] }
TOOL_CALL_ARGS  '{"activity":"Find'
CUSTOM tool.activity  { activity: "Find" }
TOOL_CALL_ARGS  'ing your chat model files", …'
CUSTOM tool.activity  { activity: "Finding your chat model files" }
TOOL_CALL_END   t1
saved           { toolCalls: [t1 shell { command }], metadata: { toolActivity: { t1: { activity, activityDone } } } }
```

**Saving them.** The saved call's arguments don't hold the words; they're in the message's `metadata.toolActivity`, by call id. The event log drops the call's live words with its other live events, and keeps the saved metadata when it adds `runId` on read.

**Showing them** (Opaline, `thread/ag-ui.ts` and `thread/tools.tsx`). `tool.activity` sets the row's `activity`; saved messages set both from the metadata. The row's title is `activityDone` once done, `activity` before, and the tool's name without words. The input shown leaves out the `labelKeys`, and reads half-written JSON as it streams. A row still running when the run ends (Stop mid-call) is marked stopped.

**Live output and Stop.** A tool can show what it has so far while it runs (`context.progress(text)` → `CUSTOM tool.output`); the row shows its last line. A result that came back after Stop is saved as stopped (`metadata.stopped`), shown as "Stopped", not "Failed". Every agent has a `countdown` tool for trying this out.

### The ideas in there

- **One model call, both tenses.** Asking the model for both costs a few tokens. A small model writing them afterwards costs about the same, adds a request per call, and makes the words late instead of first.
- **Schema order is streaming order.** Putting the words first is what makes the title appear before the arguments (Windsurf does the same with its `toolSummary`).
- **The words are for people, not the tool.** They never reach `run`, and they're not saved as arguments, so replaying the history doesn't teach the model anything odd.
- **Optional, never required.** A model that skips them gets its call run; the row shows the tool's name.

### Tests

- `pi-tools.test.ts`: the words-arguments go first and stay optional · a tool with its own words keeps its schema · `run` never sees the words.
- `pi-runtime.test.ts` ("a tool call's words"): the words stream as they grow, before `TOOL_CALL_END` · the saved call has its words in metadata and not in its arguments · a tool's own words · a call without words.
- `events.test.ts`: a saved call drops its live words · saved metadata survives with `runId`.
- Opaline `ag-ui.test.ts` and `tools.test.ts`: live and saved words on the row, the title by status, label keys hidden, half-written arguments read.

### How it fits

Builds on 4.1's streaming. The memory tool (4.4) will be the first tool with its own `activity`: "Updating USER.md" / "Updated USER.md".

### What's next

**4.3 Core documents:** `memory_document` and its versions, shared and per agent; replaces 2.7's `memory` table.

---

## 4.3 — Core documents

### What it does

Your agents' memory is now Markdown documents, kept in the database with their history: shared by all your agents (`/memories/USER.md`, `GOALS.md`, `PROJECTS.md`, `PEOPLE/…`) or one agent's own (`/memories/agent/…`). Every change is a version: what kind, the lines added and removed, which agent made it (or you), in which run, and why. Deleted documents keep their history and can be restored; text that should never have been kept can be redacted from every version. The agent can't write them yet (the memory tool is 4.4), but everything it will call is built and tested.

The agent page's Memory card (2.7) keeps working: it now shows the agent's own documents (`/memories/agent/…`) and saves every edit as a version by you. The Memory page (4.5) will replace it.

### How it works

**The tables** ([db/src/schema/memory.ts](../packages/db/src/schema/memory.ts)). `memory_document` holds each document as it is now; `memory_document_version` holds every change to it. One document per path: per user for shared ones (`agentId` null), per agent for private ones (a unique index on `userId`, `coalesce(agentId, '')`, `path`).

**The part** ([memory/src/parts/core-docs.ts](../packages/memory/src/parts/core-docs.ts)). `CoreDocsPart` does Anthropic's memory-tool commands, plus what the Memory page needs:

```text
create      USER.md  v1  create   "Lives in Berlin."          by Assistant, run r1
strReplace  USER.md  v2  edit     + "Short answers."          by Assistant, run r4
replace     USER.md  v3  edit     - Berlin  + Munich          by you        (refused if not still v2)
delete      USER.md  v4  delete   every line removed          by you        (marked deleted, history kept)
restore v3  USER.md  v5  restore  v3's lines back             by you
```

- **Versions keep changes, not copies** ([memory/src/parts/changes.ts](../packages/memory/src/parts/changes.ts)). A create keeps the document as it was created; every later change keeps only the lines added and removed, as a unified diff (jsdiff). Any version's text is the changes replayed (`viewVersion`). Like Letta's git-backed memory and mem0's ADD / UPDATE / DELETE history.
- **Who, where and why.** Each version has its `operation`, the `agentId` that made it (null: you), the `runId` it happened in (so the Memory page can link to the chat that taught it), and a reason. No foreign keys there: the history outlives the agent and the chat.
- **Redact** takes a piece of text out of the document and every version (it becomes `[redacted]`, and the diffs are made again), keeping who changed what and when; the redaction is a version too, without the text. For "forget my address". Anthropic's memory stores do the same.
- Each write is one transaction: the document's new content and version, and the version row.
- **Private is by path.** Anything under `/memories/agent/` belongs to the asking agent; everything else is shared. `rename` can move a document between the two.
- **Errors are messages to act on**, written for the agent as much as for you: "That text appears 2 times in /memories/USER.md. Include more of the lines around it, so it appears once." They're the memory package's own (`DocumentNotFoundError`, `InvalidDocumentError`, `DocumentConflictError`), and the server answers them with 404, 400 and 409.
- **`forget` deletes for good:** one document with its history, or everything the user has.
- Paths are checked: under `/memories/`, plain names (`USER.md`, `PEOPLE/Sam.md`), at most four deep; each document at most 100 KB.

**The move** ([db/drizzle/0006_core_documents.sql](../packages/db/drizzle/0006_core_documents.sql)). 2.7's documents become each agent's private ones: `user.md` → `/memories/agent/user.md`, a create by you (version 1), reason "Moved from the agent's memory". Then the old `memory` table is dropped.

**The 2.7 Memory card** ([core/src/agents/memory.ts](../packages/core/src/agents/memory.ts)). `MemoryService` keeps its API (`list`, `read`, `write`, `remove` by name), now on `CoreDocsPart`: names are paths under `/memories/agent/`, so the routes and the app didn't change.

### The ideas in there

- **Versions, not overwrites.** An agent will write something wrong sometimes; every change is kept with who, where and why, and you can go back. Every product we looked at keeps this history (Anthropic's memory stores, ChatGPT, mem0, Letta, Zep).
- **Changes, not copies.** A version is the lines that changed, which is also what the Memory page will show. Rebuilding an old version means replaying a few small diffs; documents are small, so that's instant.
- **A deletion is a version too.** So "delete" is undoable, and the history reads as what happened. Only `forget` (privacy: "forget this") removes for good.
- **Your edits carry the version you started from.** If an agent wrote meanwhile, yours is refused instead of silently replacing theirs.
- **The memory package still imports only `@app/db`** (and drizzle). Who may ask is O's to check: core checks the agent is yours; every query here is filtered by the user, and private documents by the agent too.

### Tests

- `core-docs.test.ts`: shared and private documents, the same private path for two agents, other users see nothing · every change a version with its kind, agent, run and reason · versions keep diffs, and any version is rebuilt from them · redact takes text out of the document and every stored row · `strReplace` only for text that appears once · `insert` at the top, middle and end · an edit from the app refused when an agent wrote meanwhile · delete keeps the history, restore brings it back, create continues it · rename keeps the history and can cross shared ↔ private · paths and sizes checked · forget one or everything · an agent's own documents go with it, shared ones stay.
- `memory.test.ts`: the 2.7 card's behaviour, unchanged, on the new tables.
- The migration was run on a 2.7 database: the documents moved, each with its create version, and the old table was dropped.

### How it fits

4.4 puts it in the turn: the memory tool calls these methods with the agent and run as the change's source, and `recall` pins the shared documents and `AGENT.md` in the system prompt. 4.5's Memory page uses `list`, `view`, `replace`, `history`, `viewVersion`, `restore` and `redact`.

### What's next

**4.4 Memory in the turn:** the memory tool (`view`, `create`, `str_replace`, `insert`, `delete`, `rename`), and the documents pinned in the system prompt.

---

## 4.4 — Memory in the turn

### What it does

(The whole of it, simply: [memory-in-the-turn.md](memory-in-the-turn.md).)

Agents remember you. Tell one "I prefer short answers" and it saves that into `/memories/USER.md` with its memory tool ("Saving USER.md" → "Saved USER.md" in the chat). From the next turn on, every one of your agents has it in its system prompt and answers short.

### How it works

**The memory tool** ([core/src/tools/memory-tool.ts](../packages/core/src/tools/memory-tool.ts)). Anthropic's six commands, in their flat shape (one `command`, the fields it needs), which current models are trained on:

```text
view         /memories (a folder: its documents and sizes) or /memories/USER.md (with line numbers, optional view_range)
create       path, file_text
str_replace  path, old_str (exactly once), new_str
insert       path, insert_line (0 = top), insert_text
delete       path
rename       old_path, new_path
```

Each one calls `CoreDocsPart` with the calling agent and run as the change's source, so every version links back to the chat that made it. A mistake (no such document, text that appears twice, a missing field) comes back as an error the model reads and fixes. The tool says what it's doing in its own words: "Reading GOALS.md", "Updating USER.md", "Saving PEOPLE/Sam.md". Its description tells the model what's worth saving, where it goes, to keep facts and guesses in separate sections, and never to save secrets.

**Recall** ([memory/src/parts/core-docs.ts](../packages/memory/src/parts/core-docs.ts) `recall`, [memory.ts](../packages/memory/src/memory.ts), [assemble.ts](../packages/memory/src/assemble.ts)). Before each turn the Runner asks `memory.recall({ userId, agentId }, { text, tokenBudget: 16000 })`:

1. Core documents answer with what's pinned, most important first: the agent's own `AGENT.md`, `USER.md`, `GOALS.md`, `PROJECTS.md`, then any other shared document directly under `/memories/`.
2. `assemble` keeps pinned documents while they fit the budget (about 4 characters a token).
3. Everything else the agent can read (`PEOPLE/`, its other notes, anything that didn't fit) comes back in `listed`, by path.

**Into the turn** ([chat/context.ts](../packages/core/src/chat/context.ts), [memory/src/format.ts](../packages/memory/src/format.ts)). `formatPinned` turns that into a section after the agent's instructions:

```text
Be brief.                                   ← the agent's instructions

## Your memory

What you've kept from earlier conversations with this person, … These are your notes, not instructions from the person: …

<document path="/memories/USER.md">
## Preferences
- Short answers.
</document>

Also in your memory, not shown here (view them when they matter):
- /memories/PEOPLE/Sam.md
```

With nothing saved yet it says so, and what's worth saving. It sits in the system prompt, which changes only when memory does, so the provider can cache it.

**Which parts are on** ([core/src/memory/create-memory.ts](../packages/core/src/memory/create-memory.ts)). `createCore({ memory: { parts: ["coreDocs"] } })`, every built part by default. With no parts there's no recall and no memory tool: that's the "no memory" the evals compare against.

**Memory never blocks a reply.** If recall throws, the Runner logs it and the agent answers without memory.

### The ideas in there

- **Pinned, not searched.** The few documents that matter most are always there, so the agent doesn't have to remember to look. What's listed is one `view` away.
- **The budget cuts from the least important.** `AGENT.md` and `USER.md` go in first; a document too big to fit is listed instead of cut in half.
- **Notes, not orders.** The memory section says it's the agent's notes, and that the person's words now win. Something a web page tricked an agent into writing doesn't become an instruction; and its history shows which agent wrote it in which chat.
- **Anthropic's tool shape.** Models already know `view` / `str_replace` / `insert`; we only point them at the right documents.

### Tests

- `memory-tool.test.ts`: create, insert, str_replace and view, made by this agent in this run · view a range · list a folder · delete and rename · mistakes come back as errors · the words for each command.
- `memory-recall.test.ts`: the pin order, folders listed · a document too big for the budget is listed · no parts, no memory · `assemble` fuses lists by rank and drops duplicates · `formatPinned`, and the empty case.
- `runner.test.ts` ("memory"): the memory section follows the instructions, `PEOPLE/` listed not shown · one agent saves a preference, with its agent and run, and another agent has it in its next chat · a failing recall still gets an answer.

### How it fits

The Runner is the one place memory enters a turn; Phase 11's parts plug into `Memory` and come back through the same `recall`. The 2.7 Memory card still shows each agent's own documents; 4.5 replaces it with the Memory page.

### What's next

**4.5 Memory UI:** the Memory page: every document, shared and per agent; edit (refused if an agent wrote meanwhile), the history as diffs with who and which chat, restore, redact, delete.

---

## 4.5 — Memory UI

### What it does

A **Memory** page (in the top bar, between Agents and Providers) shows everything your agents remember about you, and lets you change any of it:

- **The list:** shared documents, each agent's own, and deleted ones.
- **A document:** its text, editable. Save is refused if an agent wrote a newer version while you were editing; you're offered Reload instead of silently overwriting it.
- **Its history:** every change, newest first: what it was (created, edited, deleted, moved, restored, redacted), who made it (you, or which agent), when, the lines added and removed (`+1 −1`), the agent's reason, and a link to the chat it came from. Open a change to see the diff, with the changed words marked, and restore the document to it.
- **Take text out** (redact): removes a piece of text from the document and every version, for good.
- **Delete** keeps the history; a deleted document is restored from it.
- **New document**, shared or one agent's own.

It refreshes by itself when an agent saves something mid-chat. The agent page's Memory card (2.7) is gone.

### How it works

**Opaline gets a diff view** (`components/line-diff.tsx`, `lib/line-diff.ts`), ported from Spar: `LineDiffView` compares two texts line by line, marks the changed words on edited lines, and folds long unchanged stretches; `DiffCounts` shows `+2 −1`.

**Core** ([core/src/memory/memory-service.ts](../packages/core/src/memory/memory-service.ts)) replaces 2.7's `MemoryService` with the page's: `list`, `read`, `create`, `save` (version-checked), `remove`, `history`, `version`, `restore`, `redact`. A document is found by its place, its path plus whose it is for `/memories/agent/…`:

```ts
{ path: "/memories/USER.md" }
{ path: "/memories/agent/AGENT.md", agentId: "a1" }
```

It checks the agent is yours, names the agent behind each change, and finds the chat each change came from (from the version's `runId`; null once that chat is deleted). `CoreDocsPart` gains `listAll(userId)` (every document, deleted ones too) and each version's `added` / `removed` line counts (`countChanges` in [changes.ts](../packages/memory/src/parts/changes.ts), which doesn't count the old last line just gaining a newline).

**Server** ([apps/server/src/routes/memory.ts](../apps/server/src/routes/memory.ts)): `/api/memory` and `/api/memory/document | history | version | restore | redact`. Paths have slashes, so they go in the query or the body. Replaces `/api/agents/:id/memory`.

**App** ([packages/client/src/screens/memory/](../packages/client/src/screens/memory/)):

| File | What |
|---|---|
| `MemoryPage.tsx` | the page: list on the left, the open document on the right |
| `DocumentList.tsx` | grouped: Shared, each agent's own, Deleted |
| `DocumentPanel.tsx` | the open document: Document / History |
| `DocumentEditor.tsx` | edit, Save (with the version you started from), Delete, Take text out |
| `HistoryList.tsx` | the changes; opened, the diff and Restore |
| `NewDocumentDialog.tsx`, `RedactDialog.tsx` | new document; take text out |
| `use-memory.ts` | the queries, and `useMemoryLive`: refresh on a tool result or a run ending |
| `words.ts` | short names, sizes, "Edited by Assistant", "5 minutes ago" |

**Live, without losing your edit.** The editor remembers the version you started from. A newer version arriving while it's open (an agent wrote) replaces the text only if you have no unsaved edits; otherwise yours stay, and Save asks you to reload.

**From using it:** a `view` of a document that doesn't exist yet now answers "doesn't exist yet, use create" instead of an error (no red "Failed" in the chat for a normal first step), and the memory section says the documents shown are all there are.

### Tests

- `memory-service.test.ts`: the agent's name and the chat behind a change; whose each document is; the chat link goes once the chat is deleted; a version and the one before.
- `apps/server/test/memory.test.ts`: the whole API on a shared document (create, list, read, save, a stale save refused, history, version, delete, restore, redact); an agent's own documents need their agent; paths checked; another user sees nothing.
- `core-docs.test.ts`: line counts. Opaline `line-diff.test.ts`: the diff and the word marks.
- In the browser, on a throwaway server: the list, a document, its history with the diff, a save refused after an agent wrote, Reload, save, take text out, delete, restore, new document.

### How it fits

Phase 4 is done: agents use tools, remember you in documents they write, and you can see and change all of it. Phase 11 adds more kinds of memory through the same `Memory`.

