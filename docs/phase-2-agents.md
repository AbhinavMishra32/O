# Phase 2 — Agents

**Status:** ✅ done · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-2--agents)

After this phase, each user can create their own agents, like "Researcher" or "Coder". An agent has a name, a job, a model, and three text files: `SOUL.md`, `USER.md` and `MEMORY.md`. All of it is stored in the **server's database**. You can open an agent, read and edit those files, rename it, or delete it. No chatting yet: that's Phase 3.

Each substep is one commit. Each section below says **what it does**, **how it works**, **how it fits**, and **what's next**.

| # | Substep | Status |
|---|---|---|
| 2.1 | [Agent table](#21--agent-table) | ✅ |
| 2.2 | [Agent files](#22--agent-files) | ✅ |
| 2.3 | [Templates](#23--templates) | ✅ |
| 2.4 | [Agent service](#24--agent-service) | ✅ |
| 2.5 | [Agent routes](#25--agent-routes) | ✅ |
| 2.6 | [Agents on Home](#26--agents-on-home) | ✅ |
| 2.7 | [Agent page](#27--agent-page) | ✅ |

---

## The big idea: an agent is rows in the server's database

```
agent                                         agent_file  (three rows per agent)
─────                                         ──────────
id        0199a3f2-…                ◀──────── agent_id   0199a3f2-…
user_id   the owner                           name       SOUL.md     who it is, how it works
name      "Researcher"                        content    "# Researcher\n\nYou are…"
job       "Finds and summarises papers"
provider  anthropic                           …          USER.md     what it knows about its user
model     claude-sonnet-4-6                   …          MEMORY.md   what it has learned
status    idle
```

The agent and its files live **on the server, in its database**. The apps (desktop, web, later phone) only see them through the API, and an agent's computer (Phase 5) never stores them. That's why an agent can switch computers without losing who it is.

**Why call them "files" if they're rows?** Because that's what they are to the agent and to you: documents with a name, which the agent reads and rewrites (Phase 4), and which you edit on the agent page. Where they're stored is a server detail.

**Why the database and not folders on the server's disk?** We started with folders (the first version of 2.2) and switched, because the server is one control plane for many users:
- **One thing to back up:** `data.db` (plus `secrets.json`).
- **One transaction:** creating an agent and its three files either fully happens or doesn't happen at all (2.4).
- **No file paths:** nothing is ever looked up by a path, so path-traversal attacks (`../../`) can't happen.
- **Scales out:** if the server ever runs as several copies, they share a database, not a disk.

---

## 2.1 — Agent table

### What it does
Adds an `agent` table to the database: one row per agent, owned by one user. (The agent's files get their own table in 2.2.)

### How it works

The table is described in TypeScript in [`packages/db/src/schema/agents.ts`](../packages/db/src/schema/agents.ts):

| Column | What | Why |
|---|---|---|
| `id` | a UUIDv7 | random (reveals nothing), but sorts by creation time |
| `user_id` | the owner, references `user.id` | `onDelete: "cascade"`: deleting a user deletes their agents |
| `name` | "Researcher" | **unique per user**: agents will message each other by name in Phase 6 |
| `job` | one or two sentences | shown on the card, and written into SOUL.md |
| `provider`, `model` | e.g. `anthropic`, `claude-sonnet-4-6` | the model it thinks with; empty until chosen |
| `status` | `idle` for now | Phase 3 adds `thinking`, `working`, `waiting`, `blocked` |
| `created_at`, `updated_at` | timestamps in milliseconds | sorting, and showing "edited 2 min ago" later |

Two **indexes**:
- `agent_user_id` on `user_id`. The most common question is "give me *this user's* agents". An index is like a book's index: the database jumps straight to the right rows instead of reading every row.
- `agent_user_name`, **unique**, on `(user_id, name)`. The database itself refuses a second "Researcher" for the same user. Two different users can both have a "Researcher".

### How a schema change reaches the database: migrations

Changing `agents.ts` doesn't change any database by itself. The steps:

```
1. edit packages/db/src/schema/agents.ts           (what we want)
2. pnpm --filter @app/db db:generate --name agents
      drizzle-kit compares the schema with the last snapshot (drizzle/meta/)
      and writes the difference as SQL:
         drizzle/0001_agents.sql   CREATE TABLE `agent` (…); CREATE INDEX …
3. next server start: openDb() runs migrate()
      looks at which migrations this database has already run
      runs only the new one, 0001_agents.sql
```

Every database (yours, a teammate's, production) ends up with the same tables by running the same numbered files in the same order. **Migrations are never edited after they're committed**; a later change gets `0002_…`.

> Your running dev server applies the new migration the next time it starts. `node --watch` only restarts when a file the server imports changes, and `.sql` files aren't imported.

### How it fits
- 2.4's `AgentService` reads and writes this table, always filtered by `user_id`.
- Phase 3 adds `chat` and `event` tables that point at `agent.id`.
- 2.2 adds the `agent_file` table, whose rows point at `agent.id`.
- Phase 5 adds a `computer_id` column (a new migration) so each agent can have its own computer.
- Phase 6 uses the unique name to resolve `send_message("Researcher", …)`.

### What's next
**2.2 — Agent files:** where SOUL.md, USER.md and MEMORY.md are stored.

---

## 2.2 — Agent files

### What it does
Stores each agent's `SOUL.md`, `USER.md` and `MEMORY.md` as rows in a new `agent_file` table, and gives core a small class to read and write them.

> **History:** the first version of this substep (commit `d42a0ef`) stored them as real files in folders on the server's disk. We moved them into the database for the reasons in [the big idea](#the-big-idea-an-agent-is-rows-in-the-servers-database). Git keeps both versions if you want to compare.

### How it works: the table

In [`packages/db/src/schema/agents.ts`](../packages/db/src/schema/agents.ts), next to `agent`:

| Column | What |
|---|---|
| `agent_id` | which agent, references `agent.id` with `onDelete: "cascade"` |
| `name` | `SOUL.md`, `USER.md` or `MEMORY.md` (an enum, nothing else is accepted) |
| `content` | the text |
| `updated_at` | when it last changed |

The **primary key is `(agent_id, name)`**: the pair must be unique, so an agent can't have two `SOUL.md` rows. A primary key made of two columns is called a *composite key*.

**Cascade** does the clean-up for us: delete an agent's row, and SQLite deletes its three file rows in the same step. No orphaned files, and no clean-up code to forget.

Like 2.1, the table reached the database through a migration, [`drizzle/0002_agent_files.sql`](../packages/db/drizzle/0002_agent_files.sql). It's a *new* file: `0001` was already committed, and committed migrations are never edited.

### How it works: the class

[`packages/core/src/agents/files.ts`](../packages/core/src/agents/files.ts):

```
new AgentFiles(db)
read(agentId, "SOUL.md")              → the text, or NotFoundError
write(agentId, "MEMORY.md", text)     → update the row if it exists, insert it if not
isAgentFileName(text)                 → is this one of the three names?
```

Two rules it enforces:
- **Only the three names.** `AgentFileName` is exactly `"SOUL.md" | "USER.md" | "MEMORY.md"` in TypeScript, and `isAgentFileName()` checks text that comes from outside (like a URL in 2.5) at runtime. The database enum is a third check.
- **100 KB per file** (`MAX_AGENT_FILE_BYTES`). Every file is read into the agent's prompt on every turn (Phase 3), so they can't grow forever.

`AgentFiles` doesn't check *who* is asking. That's on purpose: `AgentService` (2.4) checks that the agent belongs to the user first, then calls these methods. One place does ownership checks, so they can't be forgotten in another.

### Tests
[`test/agent-files.test.ts`](../packages/core/test/agent-files.test.ts): write then read, a missing file, the size limit, files deleted with their agent (cascade), and only the three names accepted.

### How it fits
- 2.3 writes the starting text for the three files.
- 2.4's `AgentService` creates an agent row and its three file rows in one transaction.
- 2.5 exposes `read` and `write` as `GET/PUT /api/agents/:id/files/:name`.
- Phase 3 reads all three to build the agent's system prompt.
- Phase 4's memory tools call `write` when the agent updates its own memory. Skills will get a table in the same style.

### What's next
**2.3 — Templates:** what a brand-new agent's SOUL.md, USER.md and MEMORY.md say.

---

## 2.3 — Templates

### What it does
Writes the starting text of a new agent's `SOUL.md`, `USER.md` and `MEMORY.md`, filled in with its name, its job and its user's name.

### How it works

[`packages/core/src/agents/templates.ts`](../packages/core/src/agents/templates.ts) is plain functions that return text:

```ts
starterFiles({ agentName: "Researcher", job: "Find and summarise papers.", userName: "Alice" })
// → { "SOUL.md": "# Researcher\n\nYou are Researcher, one of Alice's agents. …",
//     "USER.md": "# About Alice\n\nNothing yet. …",
//     "MEMORY.md": "# Researcher's memory\n\nNothing yet. …" }
```

They're TypeScript template strings (text between backticks, with `${…}` filled in), not separate `.md` files. That keeps everything in one place, with no file loading and no template library.

What each file says:
- **SOUL.md** is addressed *to the agent* ("You are Researcher…"), because the agent reads it as instructions at the start of every turn. It covers: its job, how it works (direct, asks when unsure, honest about what it did), and what its other two files are for.
- **USER.md** starts nearly empty, with a hint about what belongs there.
- **MEMORY.md** starts empty, with the same kind of hint.

If the job is left blank, SOUL.md says "Help Alice with whatever they ask." instead of an empty section.

### Why the agent's files are written in the second person
In Phase 3 the three files become the **system prompt**: the text the model sees before your message, telling it who it is. Models follow "You are X. Your job is Y." far more reliably than a description written about them.

### How it fits
- 2.4's `AgentService.create` calls `starterFiles(...)` and inserts the three rows together with the agent.
- The agent page (2.7) lets you rewrite any of it.
- Phase 3's prompt builder reads these files back.
- Phase 4 gives the agent tools to update `USER.md` and `MEMORY.md` itself, following the hints in them.

### What's next
**2.4 — Agent service:** creating, listing, renaming and deleting agents, always checking they belong to the user asking.

---

## 2.4 — Agent service

### What it does
The one place in core that creates, lists, changes and deletes agents, and reads and writes their files. Every method checks that the agent belongs to the user asking.

### How it works

[`packages/core/src/agents/service.ts`](../packages/core/src/agents/service.ts), the `AgentService` class, available as `core.agents`:

```
list(userId)                                  this user's agents, oldest first
get(userId, agentId)                          one agent, or "Agent not found"
create(userId, { name, job?, provider?, model? })
update(userId, agentId, { name?, job?, provider?, model? })
remove(userId, agentId)
readFile(userId, agentId, "SOUL.md")
writeFile(userId, agentId, "MEMORY.md", text)
```

### Creating an agent, step by step

```
core.agents.create("alice", { name: " Researcher ", job: "Find papers." })

1. cleanName(" Researcher ")    → "Researcher"     (trimmed; 1–40 chars; letters, digits, space . _ -)
2. cleanJob("Find papers.")     → "Find papers."   (trimmed; at most 500 chars)
3. checkNameIsFree              does alice already have a "researcher" (any case)?  → ConflictError
4. chooseModel                  none given → alice's default model, if she can still use it
5. newAgentId()                 → "0199a3f2-7c1e-7…"   (UUIDv7)
6. starterFiles(...)            → SOUL.md, USER.md, MEMORY.md text   (2.3)
7. ONE TRANSACTION:
     INSERT agent       (id, user_id = alice, name, job, provider, model)
     INSERT agent_file  (id, "SOUL.md",   …)
     INSERT agent_file  (id, "USER.md",   …)
     INSERT agent_file  (id, "MEMORY.md", …)
8. return get("alice", id)
```

### The ideas in there

**Transactions.** Step 7 is four inserts. If the third failed, without a transaction you'd have an agent with one file: a half-made agent. `db.transaction(...)` makes them **all-or-nothing**: if anything inside throws, SQLite undoes everything inside it. That's the main win of keeping files in the database (2.2).

**Ownership on every method.** Each method starts with `findOwnAgent(userId, agentId)`, which looks for a row with *both* that id *and* that owner:
```sql
SELECT * FROM agent WHERE id = ? AND user_id = ?
```
Bob asking for Alice's agent gets the same "Agent not found" as an id that doesn't exist. Bob can't even learn that the id is real. `AgentFiles` (2.2) doesn't check owners at all, so the service *must* check first, and it does on every path.

**Unique names, two layers.** Agents will message each other by name (Phase 6), so a user can't have two agents with the same name.
1. `checkNameIsFree` compares names ignoring case, so "researcher" clashes with "Researcher", and gives a friendly error.
2. But two requests at the same moment can *both* pass that check before either saves. That's a **race condition**. The database's unique index on `(user_id, name)` (2.1) is the backstop: the second insert fails, and the service turns that database error into the same friendly `ConflictError`. A test fires two creates at once to prove it.

**A third kind of error.** `ConflictError` joins `InvalidRequestError` and `NotFoundError` in [`errors.ts`](../packages/core/src/errors.ts). It means "this clashes with something that exists", and becomes HTTP **409 Conflict** in 2.5.

**Choosing the model.** Leave provider and model out, and the agent gets your default model, but only if you can still use it (its key or subscription is still connected); otherwise it starts with no model. Give both, and they must be a model you can use right now. Give only one, and it's an error.

**Renaming doesn't touch SOUL.md.** It says "You are Researcher…", but you may have rewritten it, so the service doesn't overwrite it. You can edit it on the agent page (2.7).

### Tests
[`test/agents.test.ts`](../packages/core/test/agents.test.ts):
- creating with starter files and the default model, or with no model;
- name rules, and duplicate names (ignoring case, two at once, but fine across users);
- unusable models refused;
- **Bob can't list, get, change, read, write or delete Alice's agent**;
- renaming (including a case-only rename), editing files, and deleting with files.

### How it fits
- 2.5 turns each method into an HTTP route.
- Phase 3's runner loads an agent with `get` and its files with `readFile` to build the prompt.
- Phase 4's memory tools use `writeFile`.
- Phase 6's `send_message("Researcher", …)` finds agents by name within the same user, relying on the names being unique.

### What's next
**2.5 — Agent routes:** the HTTP API for all of this, with tests that go through the real server.

---

## 2.5 — Agent routes

### What it does
Puts `core.agents` on the HTTP API, so the apps can use it.

### How it works

[`apps/server/src/routes/agents.ts`](../apps/server/src/routes/agents.ts), mounted at `/api/agents` in [`app.ts`](../apps/server/src/app.ts), after `requireUser`:

| Method + path | Body | Answer |
|---|---|---|
| `GET /api/agents` | | `{ agents: [...] }` |
| `POST /api/agents` | `{ name, job?, provider?, model? }` | **201** + the agent |
| `GET /api/agents/:id` | | the agent |
| `PATCH /api/agents/:id` | `{ name?, job?, provider?, model? }` | the changed agent |
| `DELETE /api/agents/:id` | | **204** |
| `GET /api/agents/:id/files/:name` | | `{ name, content }` |
| `PUT /api/agents/:id/files/:name` | `{ content }` | **204** |

Each route is three or four lines: check the body with Zod, call `core.agents` with `c.get("userId")`, return JSON. A full request:

```
PATCH /api/agents/0199a3f2-…        Authorization: Bearer …        { "name": "Scholar" }

app.ts        CORS → requireUser → userId = "alice"
agents.ts     jsonBody(changeBody)   is the body { name?: string, … }?        no → 400
              core.agents.update("alice", "0199a3f2-…", { name: "Scholar" })
                  not alice's agent              → NotFoundError       → 404
                  "Scholar" already taken        → ConflictError       → 409
                  name has odd characters        → InvalidRequestError → 400
              → 200 { id, name: "Scholar", job, provider, model, status, createdAt, updatedAt }
```

### REST, briefly
The routes follow the **REST** style: a URL names a *thing* (a "resource"), and the HTTP method says what to do with it.
- `/api/agents` is the collection: `GET` lists it, `POST` adds to it.
- `/api/agents/:id` is one agent: `GET` reads it, `PATCH` changes some fields, `DELETE` removes it.
- `/api/agents/:id/files/:name` is one of its files: `GET` reads it, `PUT` replaces it entirely.

`PATCH` vs `PUT`: **PATCH** sends only what changes (`{ name }`), and **PUT** sends the whole new thing (the full file text).

Status codes tell the app what happened without reading the message: **201 Created**, **204 No Content** (done, nothing to send back), **400** (your input is wrong), **404** (not found, or not yours), **409 Conflict** (clashes with something that exists).

### Two small details
- **Where checks live.** Zod only checks *types* here ("name is text"). The real rules (length, characters, uniqueness) live in core, so they're the same no matter who calls core, and the messages are written once.
- **Dates as numbers.** `createdAt` and `updatedAt` go out as milliseconds since 1970, like `createdAt` on saved keys. Numbers sort and compare easily in the app.

### Tests
The server tests now share a helper, [`test/helpers.ts`](../apps/server/test/helpers.ts) (`signUp(email)` returns a function that calls the API as that user). [`test/agents.test.ts`](../apps/server/test/agents.test.ts):
- create, list, rename, delete;
- read the starter SOUL.md, write MEMORY.md, unknown file → 404;
- duplicate name → 409, empty name → 400;
- **Bob gets 404 on every route for Alice's agent**, and it's unchanged afterwards.

### How it fits
- 2.6 and 2.7 call these routes from the app.
- Phase 3 adds `/api/agents/:id/chats` beside them.
- Later routes for computers, routines and approvals follow the same pattern.

### What's next
**2.6 — Agents on Home:** your agents as cards, and a "New agent" dialog.

---

## 2.6 — Agents on Home

### What it does
The home page lists your agents as cards, and **New agent** opens a dialog to create one with a name, a job and a model.

### How it works

New and changed files in `packages/client/src`:
```
lib/client.ts             + agents(), agent(), createAgent(), updateAgent(), deleteAgent(),
                            agentFile(), saveAgentFile()      one method per route from 2.5
lib/types.ts              + AgentInfo, NewAgent, AgentChanges, AgentFileName
lib/model-groups.tsx      models grouped by provider for ModelPicker (moved out of
                          DefaultModelCard so the agent forms can share it)
screens/home/
├── HomePage.tsx          the page: heading, "connect a provider" note, cards or empty state
├── AgentCard.tsx         one agent: name, job, model, status
├── NewAgentDialog.tsx    the create form
└── use-agents.ts         useAgents(): the ["agents"] query
```

Creating an agent, from click to card:
```
"New agent"        HomePage sets isCreating = true → <NewAgentDialog> opens
the form           name, job, and a ModelPicker that starts on your default model
"Create agent"     submit() reads the form → create.mutate({ name, job, provider, model })
                     → client.createAgent(...) → POST /api/agents       (2.5)
                     → core.agents.create(...)                          (2.4)
  error?           e.g. 409 "You already have an agent called Researcher"
                     → shown in the dialog, which stays open
  success          invalidateQueries(["agents"]) → useAgents() refetches → the new card appears
                     → the dialog closes
```

### The ideas in there

**Queries and mutations.** TanStack Query has two halves:
- a **query** *reads* and caches (`useAgents()` → `["agents"]`);
- a **mutation** *changes* something (`useMutation({ mutationFn: client.createAgent })`).

After a mutation succeeds, you **invalidate** the queries it affected, and they refetch. The card list never has to be updated by hand: the server is the source of truth, and the list is just its latest answer.

**One query key, many screens.** `useAgents()` can be called from any component; they all share the one cached `["agents"]` result and the one request. The same goes for `useModelGroups()`, which both the Default model card and the New agent dialog use.

**Picked vs shown model.** The dialog keeps `pickedModel` (null until you choose) separate from `shownModel` (what's displayed: your pick, else your default, else the first available model). The default isn't copied into state, so if your models finish loading after the dialog opens, the default still shows up correctly.

**Errors from the server, as-is.** The dialog doesn't re-check names; the server does (2.4), and `ApiClient` turns its `{ error }` into the message shown. Checks live in one place.

### What it looks like
A heading with **New agent** on the right, then a two-column grid of cards (one column on narrow windows). Each card: name, job (up to three lines), and a footer with the provider icon, the model's name and a status badge. With no agents, an empty state with its own **New agent** button.

### How it fits
- 2.7 makes each card open the agent's page.
- Phase 3 makes the status badge live (`thinking`, `working`…) as agents run.
- Phase 5 adds the agent's computer to the card.

### What's next
**2.7 — Agent page:** open an agent to edit its name, job, model and its three files, or delete it.

---

## 2.7 — Agent page

### What it does
Clicking an agent's card opens its page, `#/agents/<id>`, where you can:
- change its **name, job and model** (Profile);
- read and edit **SOUL.md, USER.md and MEMORY.md** (Files);
- **delete** it, after confirming.

### How it works

```
packages/client/src/screens/agent/
├── AgentPage.tsx        reads <id> from the URL, loads the agent, stacks the three cards
├── ProfileCard.tsx      name, job, model; "Save" only when something changed
├── FilesCard.tsx        a switch for the three files, and an editor for the open one
├── DeleteAgentCard.tsx  "Delete Researcher" → confirm → delete → back to Home
└── use-agent.ts         useAgent(id), useAgentFile(id, name)
```
In [`App.tsx`](../packages/client/src/App.tsx) there's a new route, `/agents/$agentId`. The `$` makes it a **path parameter**: for `#/agents/0199…`, `useParams()` gives `{ agentId: "0199…" }`. Each card on Home is now a `<Link>` to it.

### Editing a file, step by step

```
open the page          useAgentFile(id, "SOUL.md") → GET /api/agents/<id>/files/SOUL.md
                       the editor shows the saved text (draft = null)
type                   draft = your text → "unsaved changes" → the file switch is disabled
"Discard changes"      draft = null → back to the saved text
"Save SOUL.md"         PUT /api/agents/<id>/files/SOUL.md { content }
                       → refetch that file → draft = null → the switch works again
```

### The ideas in there

**Query keys as a tree.** The keys are `["agents"]` (the list), `["agents", id]` (one agent) and `["agents", id, "files", "SOUL.md"]` (one file). Invalidating `["agents"]` refreshes **everything that starts with it**. So after saving the profile, one call updates this page *and* the card on Home.

**Draft vs saved.** The editor keeps two things apart: what the server has (`file.data`) and what you've typed (`draft`). `null` means "not edited", so the box shows the saved text. That gives "unsaved changes", "discard" and "save" for free, by comparing the two.

**Not losing work.** While a file has unsaved changes, the SOUL / USER / MEMORY switch is disabled, so a stray click can't throw your edit away.

**Fresh forms with `key`.** `<ProfileCard key={agent.updatedAt} …>`: when the saved agent changes (after you save), its `updatedAt` changes, React treats it as a new component, and the form starts again from the saved values. The same trick gives each file its own editor (`key={openFile}`).

**Deleting safely.** The confirm dialog deletes, *then* navigates Home, *then* forgets the cached agent and refreshes the list. In that order, the page never tries to reload an agent that no longer exists.

**Files in a code font.** The editor uses Opaline's mono font (`font-mono text-source-sm`), since these are Markdown documents the agent reads, not form fields.

### How it fits
- Phase 3 adds a chat to this page: the agent's conversation, live.
- Phase 4 adds a Skills section, and you'll see USER.md and MEMORY.md change as the agent updates them itself.
- Phase 5 adds the agent's computer here.

### What's next
Phase 2 is done. **Phase 3 — Chat:** talk to an agent and watch it think, live. See the [roadmap](../ROADMAP.md#phase-3--chat).

---

## Try it yourself

**Two users, two teams.** Create an account and two agents, then sign out and create another account. The second one starts with no agents, and can use the same agent names.

**Look at the rows.** Each agent is one row in `agent` and three in `agent_file`:
```bash
sqlite3 ~/.o/data.db "select name, job, provider, model from agent;"
```
```bash
sqlite3 ~/.o/data.db "select agent_id, name, length(content) from agent_file;"
```

**Watch the cascade.** Delete an agent in the app, then run the second query again: its three files are gone too.

**Try to break the name rule.** Create "Researcher", then "researcher": you get a 409. Then read [`test/agents.test.ts`](../packages/core/test/agents.test.ts) to see the "two at the same moment" test.

**Read the code in this order:** `db/schema/agents.ts` → `core/agents/files.ts` → `core/agents/templates.ts` → `core/agents/service.ts` → `server/routes/agents.ts` → `client/screens/home/` → `client/screens/agent/`.
