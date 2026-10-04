# Phase 2 — Agents

**Status:** in progress · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-2--agents)

After this phase, each user can create their own agents, like "Researcher" or "Coder". An agent has a name, a job, a model, and a folder on disk holding its `SOUL.md`, `USER.md` and `MEMORY.md`. You can open an agent, read and edit those files, rename it, or delete it. No chatting yet: that's Phase 3.

Each substep is one commit. Each section below says **what it does**, **how it works**, **how it fits**, and **what's next**.

| # | Substep | Status |
|---|---|---|
| 2.1 | [Agent table](#21--agent-table) | ✅ |
| 2.2 | Agent folder | |
| 2.3 | Templates | |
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
