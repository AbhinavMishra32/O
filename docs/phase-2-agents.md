# Phase 2 — Agents

**Status:** ✅ done · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-2--agents)

After this phase, each user can create their own agents, like "Researcher" or "Coder". An agent is a **definition**: a name, a description, instructions (its system prompt) and a model, written by you. Each agent also has a **memory store**: documents it will keep for itself, empty for now. You can open an agent, edit everything, and delete it. No chatting yet: that's Phase 3.

| # | Substep | What |
|---|---|---|
| 2.1 | [Agent table](#21--agent-table) | the `agent` table, owned by a user, unique names |
| 2.2 | [Agent service](#22--agent-service) | create, list, change, delete, always checking the owner |
| 2.3 | [Agent routes](#23--agent-routes) | the HTTP API |
| 2.4 | [Agents on Home](#24--agents-on-home) | cards and the New agent dialog |
| 2.5 | [Agent page](#25--agent-page) | edit and delete one agent |
| 2.6 | [Agents as definitions](#26--agents-as-definitions) | the redesign after researching how the industry does it |
| 2.7 | [Memory store](#27--memory-store) | documents the agent keeps for itself |

> **How this phase went.** The first version gave every agent a `status` and three fixed files (SOUL.md, USER.md, MEMORY.md, first in folders on the server's disk, then in the database), filled in from templates. After researching how OpenAI, Anthropic, Mastra, LangGraph, Letta, Google and pi model agents, that was replaced (2.6). Git history keeps every version; this doc describes what exists now.

---

## The big idea: an agent is a definition

Here's what the research found, across OpenAI Agents SDK, Claude Agent SDK and Managed Agents, Mastra, Google ADK, LangGraph Deep Agents, Letta and pi.

**1. An agent is stored configuration.** Almost everyone has the same fields:

| Field | Meaning | O |
|---|---|---|
| name | what you call it | ✅ |
| description | one line on what it's for; other agents and routers read it to decide whom to hand work to | ✅ |
| instructions / system prompt | its persona, job and rules | ✅ |
| model (+ settings) | what it thinks with | ✅ (thinking level in Phase 3) |
| tools / skills / MCP | what it can do | Phase 4+ |
| sub-agents / handoffs | other agents it can use | Phase 6 |
| version history | every change saved; runs record which version ran | Phase 3 |

**2. An agent has no status.** Status belongs to a *run*, one execution of the agent:
- OpenAI responses: `queued → in_progress → completed / failed / cancelled`;
- LangGraph runs: `pending / running / success / error / interrupted`;
- Letta runs: `created → running → completed / failed / cancelled`;
- Claude Managed Agents sessions: `idle / running / terminated`.

"Is this agent busy?" is a question about its runs. That's Phase 3.

**3. Instructions and memory are separate.** You write the instructions. Memory is a separate set of documents the agent writes itself, with tools:
- Anthropic's memory tool works on files in `/memories` (view, create, str_replace, insert, delete);
- Managed Agents have memory stores (100 KB per document);
- Deep Agents keep `/memories/` files;
- Letta has memory blocks;
- Mastra has a "working memory" document.

So in O:

```
agent  (one row)                                   memory  (rows, starts empty)
──────────────                                     ───────────────────────────
id            0199a3f2-…                ◀──────── agent_id   0199a3f2-…
user_id       the owner                            name       "user.md"
name          "Researcher"                         content    "Abhinav likes short answers."
description   "Finds and summarises papers."
instructions  "You are a careful researcher. …"   (the agent will write these itself in Phase 4;
provider      anthropic                             you can add and edit them now)
model         claude-sonnet-4-6
```

Everything lives in the **server's database**. The apps see it through the API; agents' computers (Phase 5) never store it.

---

## 2.1 — Agent table

### What it does
Adds the `agent` table: one row per agent, owned by one user.

### How it works
[`packages/db/src/schema/agents.ts`](../packages/db/src/schema/agents.ts):

| Column | What | Why |
|---|---|---|
| `id` | a UUIDv7 | random (reveals nothing), but sorts by creation time |
| `user_id` | the owner, references `user.id` | `onDelete: "cascade"`: deleting a user deletes their agents |
| `name` | "Researcher" | **unique per user**: agents will message each other by name (Phase 6) |
| `description` | one line | shown on its card; read by other agents |
| `instructions` | Markdown | its system prompt |
| `provider`, `model` | e.g. `anthropic`, `claude-sonnet-4-6` | empty until chosen |
| `created_at`, `updated_at` | milliseconds | sorting; "edited 2 min ago" later |

Two **indexes**:
- `agent_user_id` on `user_id`: the most common question is "this user's agents". An index lets the database jump straight to them instead of reading every row.
- `agent_user_name`, **unique**, on `(user_id, name)`: the database itself refuses a second "Researcher" for the same user. Two users can each have one.

### How a schema change reaches the database: migrations
```
1. edit packages/db/src/schema/agents.ts            (what we want)
2. pnpm --filter @app/db db:generate --name …
      drizzle-kit compares the schema with its last snapshot (drizzle/meta/)
      and writes the difference as SQL: drizzle/0001_agents.sql
3. next server start: openDb() runs migrate()
      runs only the migrations this database hasn't run yet
```
Every database (yours, a teammate's, production) ends up the same by running the same numbered files in order. **Committed migrations are never edited**; a change gets a new number.

### What's next
**2.2:** the code that creates and changes agents, always for the right user.

---

## 2.2 — Agent service

### What it does
The one place in core that creates, lists, changes and deletes agents, checking on every call that the agent belongs to the user asking.

### How it works
[`packages/core/src/agents/service.ts`](../packages/core/src/agents/service.ts), the `AgentService` class, available as `core.agents`:

```
list(userId)                                      this user's agents, oldest first
get(userId, agentId)                              one agent, or "Agent not found"
create(userId, { name, description?, instructions?, provider?, model? })
update(userId, agentId, { …any of those… })
remove(userId, agentId)                           deletes it; its memory goes too
checkOwnership(userId, agentId)                   used by MemoryService (2.7)
```

Creating an agent, step by step:
```
core.agents.create("alice", { name: " Researcher ", description: "Finds papers.", instructions: "…" })

1. cleanName            → "Researcher"   trimmed; 1–40 chars; letters, digits, space . _ -
2. cleanDescription     → at most 300 chars
3. cleanInstructions    → at most 100 KB (they're sent to the model every turn)
4. checkNameIsFree      does alice already have a "researcher" (any case)?  → ConflictError
5. checkModel           none given → no model yet; both given → must be one alice can use right now
6. INSERT agent         id = a new UUIDv7, user_id = alice, exactly what she wrote
7. return get("alice", id)
```
Nothing is generated or filled in. What you write is what's saved.

### The ideas in there

**Ownership on every method.** Each method starts with `findOwnAgent(userId, agentId)`:
```sql
SELECT * FROM agent WHERE id = ? AND user_id = ?
```
Bob asking for Alice's agent gets the same "Agent not found" as an id that doesn't exist. He can't even learn the id is real.

**Unique names, two layers.**
1. `checkNameIsFree` compares names ignoring case and gives a friendly error.
2. Two requests at the same moment can *both* pass that check before either saves. That's a **race condition**. The unique index (2.1) is the backstop: the second insert fails, and the service turns that database error into the same friendly `ConflictError`. A test fires two creates at once to prove it.

**Three kinds of "your fault" errors** in [`errors.ts`](../packages/core/src/errors.ts): `InvalidRequestError` (bad input, 400), `NotFoundError` (404) and `ConflictError` (clashes with something that exists, 409).

### Tests
[`packages/core/test/agents.test.ts`](../packages/core/test/agents.test.ts): saving exactly what was written, only a name required, name rules, duplicates (ignoring case, two at once, fine across users), unusable models, **Bob can't list, get, change or delete Alice's agent**, renaming, deleting.

### What's next
**2.3:** putting this on the HTTP API.

---

## 2.3 — Agent routes

### What it does
Puts `core.agents` on the HTTP API.

### How it works
[`apps/server/src/routes/agents.ts`](../apps/server/src/routes/agents.ts), mounted at `/api/agents` after `requireUser`:

| Method + path | Body | Answer |
|---|---|---|
| `GET /api/agents` | | `{ agents: [...] }` |
| `POST /api/agents` | `{ name, description?, instructions?, provider?, model? }` | **201** + the agent |
| `GET /api/agents/:id` | | the agent |
| `PATCH /api/agents/:id` | any of the fields | the changed agent |
| `DELETE /api/agents/:id` | | **204** |

A request, end to end:
```
PATCH /api/agents/0199a3f2-…      Authorization: Bearer …      { "name": "Scholar" }

app.ts      CORS → requireUser → userId = "alice"
agents.ts   jsonBody(changeBody): is it { name?: string, … }?        no → 400
            core.agents.update("alice", "0199a3f2-…", { name: "Scholar" })
              not alice's agent        → NotFoundError       → 404
              "Scholar" already taken  → ConflictError       → 409
              odd characters           → InvalidRequestError → 400
            → 200 { id, name: "Scholar", description, instructions, provider, model, … }
```

**REST in one paragraph.** A URL names a *thing* and the HTTP method says what to do with it. `/api/agents` is the collection: `GET` lists it, `POST` adds to it. `/api/agents/:id` is one agent: `GET` reads, `PATCH` changes some fields, `DELETE` removes. Status codes tell the app what happened: **201** created, **204** done with nothing to return, **400** bad input, **404** not found (or not yours), **409** conflict.

**Where checks live.** Zod only checks *types* in the route ("name is text"). The real rules live in core, so they're the same for every caller and the messages are written once.

### Tests
[`apps/server/test/agents.test.ts`](../apps/server/test/agents.test.ts), using the shared [`test/helpers.ts`](../apps/server/test/helpers.ts) (`signUp(email)` returns a function that calls the API as that user): create, list, rename, delete, 409 and 400 errors, and **Bob gets 404 on every route** for Alice's agent.

### What's next
**2.4:** showing agents in the app.

---

## 2.4 — Agents on Home

### What it does
The home page lists your agents as cards (name, description, model). **New agent** opens a dialog where you write the name, description and instructions, and pick a model.

### How it works
```
packages/client/src/
├── lib/client.ts             agents(), agent(), createAgent(), updateAgent(), deleteAgent()
├── lib/types.ts              AgentInfo, NewAgent, AgentChanges
├── lib/model-groups.tsx      models grouped by provider for Opaline's ModelPicker
│                             (shared with the Default model card)
└── screens/home/
    ├── HomePage.tsx          heading, "connect a provider" note, cards or an empty state
    ├── AgentCard.tsx         one agent; links to its page
    ├── NewAgentDialog.tsx    the create form
    └── use-agents.ts         useAgents(): the ["agents"] query
```

From click to card:
```
"New agent"       → <NewAgentDialog> opens. Only the name is required.
                    The model picker starts on your default model: that's what the
                    "Default model" setting is for. Everything else starts empty.
"Create agent"    → client.createAgent(…) → POST /api/agents → core.agents.create
  error           → e.g. 409 "You already have an agent called Researcher", shown in the dialog
  success         → invalidate ["agents"] → useAgents() refetches → the card appears → dialog closes
```

**Queries and mutations.** In TanStack Query, a **query** *reads* and caches (`useAgents()`), and a **mutation** *changes* something (`createAgent`). After a mutation, you **invalidate** the queries it affected and they refetch. The list is never edited by hand: the server is the source of truth.

### What's next
**2.5:** one agent's own page.

---

## 2.5 — Agent page

### What it does
Clicking a card opens `#/agents/<id>`:
- **Profile:** name, description, model;
- **Instructions:** its system prompt, in a code-font editor;
- **Memory:** its documents (2.7);
- **Delete:** with a confirmation.

### How it works
```
packages/client/src/screens/agent/
├── AgentPage.tsx         reads <id> from the URL, loads the agent, stacks the cards
├── ProfileCard.tsx       name, description, model; "Save" only when something changed
├── InstructionsCard.tsx  edit, then Save or Discard
├── MemoryCard.tsx        the list of memory documents          (2.7)
├── MemoryDialog.tsx      read / edit / create / delete one     (2.7)
├── DeleteAgentCard.tsx   "Delete Researcher" → confirm → back to Home
└── use-agent.ts          useAgent(id), useMemories(id), useMemory(id, name)
```
The route `/agents/$agentId` in [`App.tsx`](../packages/client/src/App.tsx) has a **path parameter**: for `#/agents/0199…`, `useParams()` gives `{ agentId: "0199…" }`.

### The ideas in there

**Draft vs saved.** `InstructionsCard` keeps what the server has (`agent.instructions`) apart from what you've typed (`draft`; `null` means "not edited"). Comparing the two gives "unsaved changes", Discard and Save for free.

**Query keys as a tree.** `["agents"]` (list), `["agents", id]` (one agent), `["agents", id, "memory"]`, `["agents", id, "memory", "user.md"]`. Invalidating `["agents"]` refreshes everything under it, so saving on this page also updates the card on Home.

**Comparing like with like.** "No model" is `null` from the server, and the profile form must also use `null` (not `undefined`) for it. Otherwise `undefined !== null` would make the form think something changed and enable Save. (That was a real bug, caught in testing.)

**Deleting safely.** The confirm dialog deletes, navigates Home, *then* forgets the cached agent. In that order, the page never tries to reload an agent that's gone.

### What's next
**2.6:** stepping back to check this against how everyone else builds agents.

---

## 2.6 — Agents as definitions

### What it does
Reworks agents to match the industry model (see [the big idea](#the-big-idea-an-agent-is-a-definition)):

| Before | After |
|---|---|
| `status` column (idle, thinking…) | **gone**: status belongs to runs (Phase 3) |
| `job` | renamed **`description`** |
| SOUL.md (from a template) | **`instructions`**: a field you write |
| USER.md, MEMORY.md (from templates) | a **memory store** of documents, empty to start (2.7) |
| starter templates | **gone**: nothing is pre-written |

### How it works: a hand-written migration
[`drizzle/0003_agents_definition_and_memory.sql`](../packages/db/drizzle/0003_agents_definition_and_memory.sql):
```sql
DROP TABLE `agent_file`;
ALTER TABLE `agent` RENAME COLUMN `job` TO `description`;
ALTER TABLE `agent` DROP COLUMN `status`;
ALTER TABLE `agent` ADD `instructions` text DEFAULT '' NOT NULL;
CREATE TABLE `memory` (…);
```
Normally drizzle-kit writes migrations. But when a column disappears and another appears, it can't tell a **rename** (keep the data) from a **drop + add** (lose it), so it stops and asks. Here we wrote the SQL ourselves (`db:generate --custom`), then rebuilt drizzle-kit's snapshot with its API so it knows the new shape. Proof it worked: running `db:generate` afterwards says *"No schema changes, nothing to migrate"*. The migration was also tested on a copy of a real database before committing.

### What's next
**2.7:** the memory store.

---

## 2.7 — Memory store

### What it does
Gives each agent a set of **memory documents** (`user.md`, `projects.md`, …), stored in the database. A new agent's memory is empty. In Phase 4 the agent will read and write them itself with memory tools; for now you can add, read, edit and delete them on its page.

### How it works

**The table** (`memory` in [`schema/agents.ts`](../packages/db/src/schema/agents.ts)): `agent_id`, `name`, `content`, `updated_at`. The primary key is `(agent_id, name)`, a *composite key*, so an agent can't have two `user.md` documents. `onDelete: "cascade"` means deleting an agent deletes its memory in the same step.

**The service**, [`core/agents/memory.ts`](../packages/core/src/agents/memory.ts), available as `core.memory`:
```
list(userId, agentId)                  names, sizes and dates (not the content)
read(userId, agentId, "user.md")       one document
write(userId, agentId, "user.md", text)  create, or replace
remove(userId, agentId, "user.md")
```
Every method first calls `core.agents.checkOwnership(userId, agentId)`, so ownership is checked in one place. Names look like file names (`user.md`, `project-notes.md`: letters, digits, `.`, `_`, `-`, starting with a letter or digit, up to 100 characters), and each document is at most 100 KB.

**The routes**, [`routes/memory.ts`](../apps/server/src/routes/memory.ts), mounted at `/api/agents/:agentId/memory`:

| Method + path | Answer |
|---|---|
| `GET /api/agents/:id/memory` | `{ documents: [{ name, bytes, updatedAt }] }` |
| `GET /api/agents/:id/memory/:name` | `{ name, content, updatedAt }` |
| `PUT /api/agents/:id/memory/:name` | `{ content }` → **204** |
| `DELETE /api/agents/:id/memory/:name` | **204** |

**The UI.** `MemoryCard` lists the documents ("Nothing yet." for a new agent) with **New document**. `MemoryDialog` opens one to read, edit, save or delete it, or asks for a name for a new one.

### Why this shape
It's the same model as Anthropic's memory tool (files under `/memories`), Claude Managed Agents memory stores and Deep Agents' `/memories/`. So in Phase 4 the agent's memory tool can offer the familiar commands (`view`, `create`, `str_replace`, `insert`, `delete`, `rename`), and models trained on those tools will use it naturally.

### Tests
- [`packages/core/test/memory.test.ts`](../packages/core/test/memory.test.ts): starts empty; write, list, read, replace, remove; name and size rules; only the owner; deleted with the agent.
- [`apps/server/test/agents.test.ts`](../apps/server/test/agents.test.ts): the same through the API, including **Bob gets 404 on every memory route**.

### How it fits
- Phase 3 puts the instructions (and the memory list) into the agent's context on every run.
- Phase 4 gives the agent memory tools over this store.
- Phase 6 adds a shared memory store several of your agents can use.

### What's next
Phase 2 is done. **Phase 3 — Chat:** sessions, runs (where status finally lives), streaming. See the [roadmap](../ROADMAP.md#phase-3--chat).

---

## Try it yourself

**Look at your database** in a browser, at https://local.drizzle.studio:
```bash
DATA_DIR=$HOME/.o pnpm --filter @app/db exec drizzle-kit studio
```

**Two users, two teams.** Create an account and two agents, sign out, create another account: it has no agents, and can reuse the names.

**Watch the cascade.** Add a memory document to an agent, delete the agent, and look at the `memory` table: the document is gone too.

**Try the name rule.** Create "Researcher", then "researcher": 409. Then read the "two requests at the same moment" test in [`agents.test.ts`](../packages/core/test/agents.test.ts).

**Read the code in this order:** `db/schema/agents.ts` → `core/agents/service.ts` → `core/agents/memory.ts` → `server/routes/agents.ts` + `memory.ts` → `client/screens/home/` → `client/screens/agent/`.
