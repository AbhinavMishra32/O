# Memory architecture

O's memory: a persistent, memory-native layer that lets personal agents understand their user over time, learn from experience, react to changes, and spot useful opportunities.

It is **pluggable by design**. Every module can be switched on or off ("memory is just the Markdown documents", "memory is just the graph"), and the whole layer can be replaced by an external memory service (mem0, past.dev, Zep…) without touching the agent. Our own architecture, described here, is the default, and is planned as its **own open repository and release** (see [Release](#13-release)).

**Status:** design. Built in steps: the contract and Markdown core documents in [Phase 4](../ROADMAP.md#phase-4--tools--memory), the rest in [Phase 11](../ROADMAP.md#phase-11--advanced-memory), standing intents and opportunities in [Phase 12](../ROADMAP.md#phase-12--proactivity). Measured by the memory benchmarks in [evals.md](evals.md).

- [1. Overview](#1-overview)
- [2. Memory storage](#2-memory-storage)
- [3. Ingestion and processing](#3-ingestion-and-processing)
- [4. Retrieval and context assembly](#4-retrieval-and-context-assembly)
- [5. Event-driven memory and standing intents](#5-event-driven-memory-and-standing-intents)
- [6. Proactive intelligence: the Opportunity Engine](#6-proactive-intelligence-the-opportunity-engine)
- [7. Multi-agent memory](#7-multi-agent-memory)
- [8. Security, provenance and corrections](#8-security-provenance-and-corrections)
- [9. Pluggable by design](#9-pluggable-by-design)
- [10. Configurations](#10-configurations)
- [11. Technology stack](#11-technology-stack)
- [12. The lifecycle](#12-the-lifecycle)
- [13. Release](#13-release)
- [14. Prior art](#14-prior-art)

---

## 1. Overview

Memory exists independently of the agent runtime, conversations and computers. Multiple agents belonging to one user share a common understanding of their world, while keeping their own private memories and learned behaviors.

```text
   Chats · Apps · Files · Browser · Agent Actions
                         │
                         ▼
                EXPERIENCE JOURNAL
                    PostgreSQL
                         │
                         ▼
                 MEMORY PROCESSOR
          Extract · Classify · Resolve · Update
                         │
          ┌──────────────┼──────────────┐
          ▼              ▼              ▼
     WORLD GRAPH     CORE MEMORY     EPISODIC
      Graphiti        PostgreSQL       MEMORY
      + Neo4j         User model       PostgreSQL
      Relationships   Preferences      Experiences
      Temporal facts  Goals/beliefs    Outcomes
          │              │              │
          └──────────────┼──────────────┘
                         │
                 MEMORY INTELLIGENCE
                         │
         ┌───────────────┼─────────────────┐
         ▼               ▼                 ▼
       RECALL         REFLECTION        AUTONOMY
     Context for      Dreaming &       Event triggers
     agent runs       consolidation    Opportunities
         │               │                 │
         │               ▼                 ▼
         │          Update memory      Agent inbox
         │                                 │
         └───────────────┬─────────────────┘
                         ▼
                     PI RUNTIME
                         │
                  Tools / Computers
                         │
                    New events
```

---

## 2. Memory storage

Five complementary forms of memory.

### A. Experience Journal

**Technology:** O's `event` table (SQLite today, PostgreSQL when hosted), with a full-text index

The authoritative record of conversations, actions, observations and events. In O this is **the `event` table that already records every chat** (Phase 3): every message, in order, with its owner, chat, run and time. Nothing is copied into a second table. Messages that don't come from a chat (emails, calendar events, webhooks) widen the same table with a `source` column when connectors arrive.

Examples: a conversation about an upcoming interview · an email from a recruiter (with connectors) · a browser task an agent completed · a failed deployment.

Large documents and attachments live in S3/R2, referenced from the database.

**Purpose:** keep the original evidence, so derived memories can be verified, rebuilt or corrected. Every other part is built from it, which is what lets a part switched on later back-fill itself, and a move to another memory system be a replay. The memory package reads it through a small `Journal` interface ([§9](#9-pluggable-by-design)), so it doesn't depend on O's tables.

### B. Temporal World Graph

**Technology:** Graphiti + Neo4j · **Inspiration:** Zep / Graphiti

Entities, relationships and facts that change over time.

```text
User
 ├── WORKS_ON → Project A
 │                └── USES → TypeScript
 ├── KNOWS → Person B
 │             └── WORKS_AT → Company X
 └── APPLIED_TO → Company Y
                    └── STATUS → Interviewing
```

Graphiti processes incoming episodes, resolves entities, creates relationships and keeps temporal validity: every fact has `valid_at` / `invalid_at`, and a fact that stops being true is invalidated, not deleted. When an application moves from *Interviewing* to *Offer Received*, the old status stays available as history and the new one becomes current. Facts keep references to the episodes that support them.

### C. Core Memory and User Model

**Technology:** versioned Markdown documents in PostgreSQL · **Inspiration:** Letta, Honcho, Hindsight

Compact, high-value understanding that agents need often:

- `USER.md`: profile, preferences, communication style
- `GOALS.md`: current and long-term goals
- `PROJECTS.md`: important ongoing projects
- `AGENT.md`: this agent's own knowledge and conventions
- `PEOPLE/`: summaries of important relationships, retrieved when needed

Core memory tells apart:

- **Facts:** stated, or supported by evidence
- **Preferences:** the user's choices and conventions
- **Inferences:** uncertain interpretations drawn from experience
- **Goals:** current objectives and priorities

Inferences keep their evidence and a confidence level; they are not promoted to facts automatically. Core memory stays small: details live in the other layers and are retrieved when needed.

### D. Episodic Memory

**Technology:** PostgreSQL + full-text search · **Inspiration:** Hindsight

Meaningful experiences: their goal, actions, outcome and lessons.

```text
Episode: Job Search Session

Goal: Find remote engineering roles
Actions: Reviewed 20 openings
Outcome: 3 applications submitted
Observation: One source had outdated listings
Evidence: Original run and tool events
```

Episodes summarise related activity without replacing the events underneath. They answer: *What happened in the last job search? Why did the earlier deployment fail? What worked last time?*

### E. Procedural Memory

**Technology:** PostgreSQL lessons + versioned `SKILL.md` files · **Inspiration:** Google ReasoningBank ([arXiv 2509.25140](https://arxiv.org/abs/2509.25140), ICLR 2026)

Reusable knowledge about **how** to get things done. Successful *and failed* trajectories are judged and distilled into short lessons (a strategy, or a pitfall to avoid), not stored as raw traces.

Example: repeated browser failures show that a site loads its results asynchronously → lesson: *check that results have refreshed before continuing*.

Lessons that prove useful are promoted to skills after validation. Procedural memory is kept separate from personal facts and preferences.

---

## 3. Ingestion and processing

Ingestion runs independently of interactive agent runs.

### Immediate processing

Triggered by meaningful events: an explicit "remember this", a correction from the user, an important decision, a confirmed change from a connected app.

```text
New event
   ↓
Save the original experience (journal)
   ↓
Extract candidate information
   ↓
Resolve entities, compare with existing facts
   ↓
Verify the source, classify the information
   ↓
Update the relevant memory stores
   ↓
Emit meaningful change events
```

The Memory Processor uses LLM extraction where needed. Graphiti handles temporal graph ingestion; our own code maintains core documents and episodes.

### Background processing: Dreaming

**Inspiration:** Letta sleep-time agents, Honcho's Dreamer

Background jobs periodically review recent experiences and existing memory to:

- consolidate repeated observations
- find stale or contradictory information
- recognise recurring preferences
- improve core-memory summaries
- extract reusable strategies from agent outcomes
- spot potentially useful opportunities

For example, several conversations showing the same communication preference become one stable preference.

Dreaming runs in the background on a timer, in the same worker that absorbs new events (a cursor over event ids per user and part: restart-safe, nothing extra to deploy). It needs neither the user's computer nor an open conversation. Every memory update is versioned and traceable. When work moves to separate processes (Phase 9), Inngest or similar takes over the scheduling.

---

## 4. Retrieval and context assembly

Before an agent run, the **Context Assembler** retrieves only what's relevant.

```text
Incoming message / agent event
              │
              ▼
       Context Assembler
              │
     ┌────────┼─────────┐
     ▼        ▼         ▼
   Core     Graph     Episodic
  Memory    Search     Search
     │        │         │
     └────────┼─────────┘
              ▼
    Rank and deduplicate
              │
     Apply context budget
              │
              ▼
          Pi Runtime
```

Retrieval combines:

- Graphiti's hybrid semantic + keyword search
- temporal graph relationships
- PostgreSQL full-text search
- recency, relevance, source reliability and memory scope
- relevant procedural lessons

Frequently useful core information is included automatically; larger memories are retrieved on demand. Complex historical questions can trigger deeper retrieval and evidence-based synthesis. The assembler enforces a token budget and marks confirmed facts apart from uncertain inferences.

---

## 5. Event-driven memory and standing intents

**Technology:** PostgreSQL + Inngest · **Inspiration:** OpenClaw standing intents, event-driven workflow systems

Agents react to external events and to changes in memory.

### Creating an intent

> Notify me whenever a company I've applied to sends an offer.

An LLM turns the request into a structured **standing intent**:

- event type and matching conditions
- relevant entities or graph relationships
- the authorised agent and action
- permissions, cooldowns and expiry

The intent is validated, authorised and stored in PostgreSQL.

### Trigger execution

```text
Email / external event
          ↓
Memory ingestion
          ↓
Graphiti updates facts
          ↓
Verified change detected
          ↓
memory.fact_changed
          ↓
Event Router
          ↓
Standing Intent Matcher
          ↓
Condition satisfied
          ↓
Queue agent run
          ↓
Recall relevant memory
          ↓
Agent performs the authorised action
```

Graphiti keeps the knowledge; a separate adapter detects meaningful state transitions and publishes normalised events. The matcher evaluates structured conditions deterministically where it can; ambiguous ones get a lightweight LLM check after filtering.

**The main agent only wakes when a condition qualifies.**

Trigger kinds: time schedules, app/webhook events, graph-state transitions, and semantically evaluated conditions. Inngest gives durable execution, retries and continuation (events, cron, `step.waitForEvent`, per-user concurrency); PostgreSQL stays the source of truth for intents and authorisation.

---

## 6. Proactive intelligence: the Opportunity Engine

**Inspiration:** Hark's proactive behaviour, Letta/Honcho reflection

Standing intents handle what the user already authorised. The **Opportunity Engine** finds useful actions nobody asked for. It runs two ways:

- **Event-driven:** significant events, finished workflows and clusters of related memory changes start an opportunity review.
- **Periodic:** background reflection reviews active goals, unresolved work and recent experience for useful next steps.

Example: the system notices repeated job applications, follow-up requests and scattered application records, and proposes a consolidated application dashboard.

```text
Recent experiences + goals
             ↓
    Opportunity discovery
             ↓
      Candidate suggestion
             ↓
 Evaluate relevance, novelty,
 evidence and interruption cost
             ↓
     Save opportunity
             ↓
   Deliver at a suitable time
             ↓
  User accepts / dismisses
             ↓
       Learn from feedback
```

Opportunities are stored apart from memory facts and standing intents. They can be deferred, dismissed, expired or accepted; feedback shapes future suggestions.

**A discovered opportunity never authorises an action by itself.** The agent may propose a task; anything consequential still goes through permission checks (Sentinel, [Phase 7](../ROADMAP.md#phase-7--sentinel-approvals--vault)).

---

## 7. Multi-agent memory

One shared world model per user; many independently learning agents.

```text
                  USER
                    │
           SHARED WORLD GRAPH
           SHARED USER MEMORY
                    │
         ┌──────────┼──────────┐
         ▼          ▼          ▼
     Researcher    Coder    Assistant
         │          │          │
       Private    Private    Private
       Memory     Memory     Memory
         │          │          │
         └──────────┼──────────┘
                    ▼
            Shared Experiences
            Agent Messaging
```

Shared: user facts, goals, relationships, authorised project knowledge. Private to each agent: its core memory, procedural lessons and uncertain assessments. Agent-to-agent messages are ordinary events and feed memory processing. Access controls decide which scopes each agent can read or change; an agent's private inferences never become shared facts automatically.

---

## 8. Security, provenance and corrections

Every memory has an owner, a source, timestamps and a trust class. The system tells apart user statements, external content, agent observations and model inferences.

- Untrusted websites and tool output can't create instructions or authorise autonomous behaviour.
- Memory claims keep their supporting evidence.
- Corrections supersede outdated facts; they don't create competing "current" versions.
- Users can inspect, edit and delete memories.
- Deletion propagates to derived graph records, indexes and summaries.
- Cross-user access is enforced by the backend, never by prompts or graph namespaces alone.
- Memory changes never bypass the Sentinel permission system.

Memory, connector credentials and agent identity stay outside Daytona computers.

---

## 9. Pluggable by design

Three rules make every configuration in §10 possible. The code-level design is in [phase-4-memory.md](phase-4-memory.md) (the contract) and [phase-11-advanced-memory.md](phase-11-advanced-memory.md) (the parts).

1. **One interface: `MemoryPart`.** Each kind of memory (conversation search, core documents, episodes, the graph, lessons) is a part. Someone else's memory system (mem0, past.dev, Zep) is a part too, behind a thin adapter.
2. **`Memory` is the parts that are on.** It asks each of them on recall and combines the answers. Leave a part out and it's off; nothing else changes.
3. **The memory package depends on nothing in O** except its tables. It reads messages through a `Journal` interface and makes LLM calls through a `MemoryModel` interface; O implements both.

### The contract

```ts
/** One kind of memory. Ours, or someone else's behind an adapter. */
interface MemoryPart {
  name: string
  /** Fold new journal entries in (oldest first, at least once each). */
  absorb?(userId: string, entries: JournalEntry[]): Promise<void>
  /** What this part knows that's relevant, best first. `asOf` asks "what was true then". */
  recall(scope: Scope, query: RecallQuery): Promise<MemoryItem[]>
  /** Delete, including everything derived from it. */
  forget(scope: Scope, target: ForgetTarget): Promise<void>
  /** Background tidy-up (Dreaming). */
  consolidate?(userId: string): Promise<void>
}
```

Every `MemoryItem` carries its kind (fact, preference, inference, goal, episode, lesson…), its validity in time when the part keeps it, its confidence for inferences, and the journal events it came from.

### How it runs

```text
after every run
   │
   ▼
MemoryWorker: for each part that absorbs, the events after its cursor
   ├─► conversation   (nothing to absorb: it searches the journal directly)
   ├─► core docs      extract → classify → resolve → update, versioned
   ├─► episodes       summarise what happened
   ├─► graph          episodes into Graphiti
   └─► lessons        judge the run, distil a lesson
   each cursor moves forward only after its part succeeds

before every turn
   │
   ▼
Memory.recall: every part at once
   │
   ▼
assemble: fuse by rank, drop duplicates, fit the token budget
   │
   ▼
pinned (core documents) → system prompt · found → next to your message, this turn only
```

A part switched on later starts with its cursor at 0 and back-fills from the journal.

### What external memory systems lack, and how we cope

| Missing | Typical cases | What we do |
|---|---|---|
| Time (`asOf`) | mem0's graph has no time dimension | ignore `asOf` for that part; order by when it was said |
| Superseding updates | mem0 open-source v3 extraction only adds | rely on our core documents for corrections, or keep the newest |
| Provenance back to the source | mem0, LangMem | the adapter keeps a map from its ids to our event ids |
| Deletion that propagates | per item only in most; past.dev propagates | the adapter deletes what it mapped; the journal is the truth |
| A token budget | only some return context blocks | `assemble` counts and cuts for every part |
| Instant ingest | mem0 v3, past.dev, Zep are async | `absorb` resolves when accepted; the eval harness waits for the provider to finish |
| Who may see what | native in past.dev only | the user is the scope we pass; never more |

---

## 10. Configurations

The same agent, different memory: which parts are passed to `Memory`, one line of configuration.

| Configuration | Parts | When |
|---|---|---|
| **None** | — | the baseline in evaluations |
| **Conversation only** | conversation | plain search over everything said; the line every part must beat |
| **Documents only** | core documents | Phase 4: the simplest real memory |
| **Graph only** | graph | relationship-heavy use; testing Graphiti alone |
| **Full** | all of ours | the product, and our benchmark entry |
| **External** | mem0 or past.dev | comparison, or a user who prefers one |
| **Hybrid** | ours + an external part | if an external system beats us on one kind of memory |

"Full vs plain search vs none, same agent, same model" is the core comparison in our benchmarks ([evals.md](evals.md)).

---

## 11. Technology stack

| Component | Technology |
|---|---|
| Main control plane | TypeScript + Hono |
| Agent reasoning | pi agent core |
| Durable history and memory metadata | Drizzle: SQLite today, PostgreSQL when hosted |
| Temporal knowledge graph | Graphiti + Neo4j (FalkorDB as a lighter option) |
| Graph processing | Python worker (Graphiti's REST server) |
| Core and episodic memory | the same database |
| Historical search | full-text search over the `event` table (SQLite FTS5, then PostgreSQL) |
| Graph retrieval | Graphiti hybrid search |
| Background jobs and triggers | an in-process worker (cursors over event ids) from Phase 11; Inngest when work moves to separate processes and for standing intents |
| Procedural knowledge | versioned `SKILL.md` |
| Opportunity engine | TypeScript + LLM evaluation |
| Computer execution | Daytona / `ComputerProvider` |
| Large documents and attachments | S3 / R2 |

Separate vector databases, Honcho, Mem0, Hindsight and Supermemory are not required in the initial architecture. Graphiti is the chosen temporal-memory implementation, and stays replaceable behind `temporalGraph` if evaluations show something better.

**Today O runs on SQLite** (one server). The memory parts are written against the same Drizzle layer; PostgreSQL arrives with [Phase 9](../ROADMAP.md#phase-9--hosting).

---

## 12. The lifecycle

Four continuous cycles:

- **Learning:** new experiences are recorded, interpreted and folded into the right stores.
- **Remembering:** before a run, the Context Assembler retrieves relevant personal knowledge, past experiences and learned strategies.
- **Reacting:** verified external events and memory changes are matched against authorised standing intents, waking an agent when needed.
- **Anticipating:** background reflection finds useful opportunities, weighs them, and presents some.

Every completed action creates new experiences, feeding the learning cycle again.

> **Memory is not merely a retrieval system. It is the persistent intelligence layer of the personal agent.**

It keeps an evolving understanding of the user's world, grounds decisions in past experience, improves future work, supports autonomous reactions and enables proactive behaviour, while staying inspectable, correctable, secure, and independent of any particular model or computer provider.

---

## 13. Release

The memory layer is planned as its **own open repository** (name to be decided), published once it holds up on the benchmarks:

- the `MemoryPart` contract, `Memory` and the worker
- our parts: conversation, core documents, episodes, graph, lessons
- parts for external memory systems (mem0, past.dev, Zep), so anyone can compare
- the benchmark harness and our results, reproducible ([evals.md](evals.md))

It's the centrepiece of the public story ([brand-marketing.md](brand-marketing.md)): a new memory architecture, with numbers.

---

## 14. Prior art

What each module borrows from, and what's different.

| System | What it does | Shape |
|---|---|---|
| [Graphiti / Zep](https://github.com/getzep/graphiti) | temporal knowledge graph: facts with `valid_at` / `invalid_at`, invalidated not deleted | Python; `add_episode`, `search`; Neo4j / FalkorDB / Neptune; REST + MCP servers. Zep Cloud has a TS SDK; Zep Community Edition is deprecated in favour of Graphiti |
| [mem0](https://docs.mem0.ai) | memory API scoped by `user_id` / `agent_id` / `run_id` | TS SDK `mem0ai`; add / search / get / update / delete / history; graph memory now cloud-only and not temporal |
| [past.dev](https://past.dev) | memory API that returns what's true now, what it replaced, who may see it, and where it came from | `POST /ingest` (with the original timestamp), `POST /recall` by identity, deletion propagates; core closed, benchmark harness public. Reports **85.03% on BEAM at 10M tokens** ([harness](https://github.com/pastdotdev/benchmarks/tree/main/beam)) |
| [Letta](https://docs.letta.com) | memory blocks in the context window; sleep-time agents edit them in the background | inspiration for Dreaming and core docs |
| [Honcho](https://honcho.dev) | per-peer representations, peer cards, a background Dreamer | inspiration for the user model |
| [Hindsight](https://github.com/vectorize-io/hindsight) | world facts, experiences, observations, mental models; retain / recall / reflect | inspiration for episodic memory and confidence |
| [ReasoningBank](https://arxiv.org/abs/2509.25140) | lessons distilled from successful and failed trajectories | the model for procedural memory |
| [Inngest](https://www.inngest.com/docs) | durable functions: events, cron, `waitForEvent`, per-key concurrency | triggers, Dreaming, intent execution |
