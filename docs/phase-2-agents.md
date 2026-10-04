# Phase 2 — Agents

**Status:** in progress · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-2--agents)

After this phase, each user can create their own agents, like "Researcher" or "Coder". An agent has a name, a job, a model, and a folder on disk holding its `SOUL.md`, `USER.md` and `MEMORY.md`. You can open an agent, read and edit those files, rename it, or delete it. No chatting yet: that's Phase 3.

Each substep is one commit. Each section below says **what it does**, **how it works**, **how it fits**, and **what's next**.

| # | Substep | Status |
|---|---|---|
| 2.1 | [Agent table](#21--agent-table) | ✅ |
| 2.2 | [Agent folder](#22--agent-folder) | ✅ |
| 2.3 | [Templates](#23--templates) | ✅ |
| 2.4 | Agent service | |
| 2.5 | Agent routes | |
| 2.6 | Agents on Home | |
| 2.7 | Agent page | |

---

## The big idea: an agent lives in two places

```
DATABASE  (agent table)                     DISK  (~/.o/users/<userId>/agents/<agentId>/)
───────────────────────                     ─────────────────────────────────────────────
id        0199a3f2-…                        SOUL.md     who it is, how it works
userId    the owner                         USER.md     what it knows about its user
name      "Researcher"                      MEMORY.md   what it has learned
job       "Finds and summarises papers"     skills/     its own skills (Phase 4)
model     anthropic / claude-sonnet-4-6
status    idle
```

**Rule of thumb:** if the app needs to *find, list or filter* it, it goes in the database. If the *agent reads it as text*, it goes in a file.

Why not put everything in the database?
- **The agent edits these files itself** (Phase 4 gives it memory tools). Files are the natural thing for an LLM to read and rewrite.
- **You can look at them.** Open the folder, read your agent's memory, back it up, diff it.
- **They grow.** A memory file is a document, not a field.

Keeping two stores in step is the price: creating an agent writes a row *and* a folder, and if one fails we must undo the other. That's substep 2.4.

---

## 2.1 — Agent table

### What it does
Adds an `agent` table to the database: one row per agent, owned by one user.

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
- Phase 5 adds a `computer_id` column (a new migration) so each agent can have its own computer.
- Phase 6 uses the unique name to resolve `send_message("Researcher", …)`.

### What's next
**2.2 — Agent folder:** creating, reading and deleting `~/.o/users/<userId>/agents/<agentId>/`, safely.

---

## 2.2 — Agent folder

### What it does
Creates, reads, writes and deletes an agent's folder on disk. It doesn't touch the database; 2.4 joins the two.

### How it works

[`packages/core/src/agents/home.ts`](../packages/core/src/agents/home.ts) has one class, `AgentHomes`:

```
new AgentHomes(dataDir)             remembers <dataDir>/users

create(userId, agentId, files)      make the folder, skills/, and the three files
readFile(userId, agentId, "SOUL.md")
writeFile(userId, agentId, "MEMORY.md", text)
remove(userId, agentId)             delete the folder and everything in it
folderFor(userId, agentId)          the folder's path, after the safety checks
```

Creating an agent's home, step by step:
```
create("alice", "0199a3f2-…", { "SOUL.md": "...", "USER.md": "...", "MEMORY.md": "..." })
  1. folderFor() checks both ids  →  ~/.o/users/alice/agents/0199a3f2-…
  2. mkdir ~/.o/users/alice/agents      (recursive: creates missing parents)
  3. mkdir …/0199a3f2-…                  (NOT recursive: fails if it already exists)
  4. mkdir …/0199a3f2-…/skills
  5. write SOUL.md, USER.md, MEMORY.md
```

### Safety: path traversal

The classic attack on file code: if a path is built from text someone sent, they can send `../`.

```
join("~/.o/users/alice/agents", "../../bob/agents/x")   →   ~/.o/users/bob/agents/x   😬
```

`AgentHomes` blocks this three ways:
1. **Ids must look like ids.** `SAFE_ID = /^[A-Za-z0-9_-]+$/`: letters, digits, `-`, `_`. Our ids (UUIDs, Better Auth ids) always pass; anything with `/` or `.` fails.
2. **File names come from a fixed list.** Only `SOUL.md`, `USER.md` and `MEMORY.md`. In TypeScript, `AgentFileName` is exactly those three, *and* the code checks again at runtime, because a value from a URL could be anything.
3. **A final check:** the built path must still start with `<dataDir>/users/`.

One layer would do. Three means a mistake in one doesn't become a hole.

### Two more details

**Size limit.** Every file is read into the agent's prompt on every turn (Phase 3), so `writeFile` refuses anything over 100 KB (`MAX_AGENT_FILE_BYTES`).

**Writing safely.** `writeFileSafely()` writes to `SOUL.md.tmp` and then **renames** it to `SOUL.md`. A rename is all-or-nothing on every operating system. If the server crashes mid-write, you're left with the old file intact, never half a new one.

### Tests
[`test/agent-home.test.ts`](../packages/core/test/agent-home.test.ts): creating the folder, refusing a duplicate, read and write, the size limit, `../` attacks, a missing agent, and removal.

### How it fits
- 2.3 writes the starting text for the three files.
- 2.4's `AgentService` calls `create` and `remove` together with the database.
- 2.5 exposes `readFile` and `writeFile` as `GET/PUT /api/agents/:id/files/:name`.
- Phase 3 reads all three files to build the agent's system prompt.
- Phase 4's memory tools call `writeFile` when the agent updates its own memory.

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
- 2.4's `AgentService.create` calls `starterFiles(...)` and hands the result to `AgentHomes.create`.
- The agent page (2.7) lets you rewrite any of it.
- Phase 3's prompt builder reads these files back.
- Phase 4 gives the agent tools to update `USER.md` and `MEMORY.md` itself, following the hints in them.

### What's next
**2.4 — Agent service:** creating an agent writes a database row *and* a folder. Making those two stay in step.
