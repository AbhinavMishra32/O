# Roadmap

How O gets built, one phase at a time. [ARCHITECTURE.md](ARCHITECTURE.md) says **what** we're building; this file says **in what order**, **what gets coded** in each step, and **what you'll learn**.

O is a **multi-user** platform: one server (the control plane) serves everyone. Each user has their own keys, settings and agents. You might have 5 agents talking to each other; someone else has their own 10. Every phase is built with that in mind.

| # | Phase | You can… | Status |
|---|---|---|---|
| 1 | [Foundation](#phase-1--foundation) | create an account, connect models (keys or subscriptions) | ✅ done |
| 2 | [Agents](#phase-2--agents) | create named agents with a soul | 🚧 in progress |
| 3 | [Chat](#phase-3--chat) | talk to an agent and watch it think live | |
| 4 | [Memory & skills](#phase-4--memory--skills) | agents remember you and learn skills | |
| 5 | [Computers](#phase-5--computers) | give each agent a machine to work on | |
| 6 | [Messaging](#phase-6--messaging) | your agents talk to each other | |
| 7 | [Sentinel](#phase-7--sentinel--approvals) | approve risky actions before they happen | |
| 8 | [Routines](#phase-8--routines) | agents wake up on their own | |
| 9 | [Cloud](#phase-9--cloud-computers--hosting) | run agents on Daytona / E2B, server in the cloud | |
| 10 | [Everywhere](#phase-10--everywhere) | phone app, live computer view, connectors | |

---

## How a phase gets built

**Each phase is split into substeps. Each substep is one commit** (5–10 per phase), pushed to `main`.

After every commit, that phase's doc, `docs/phase-N-<name>.md`, gets a new section for the substep:

- **What it does:** in plain words.
- **How it works:** the "you do X → here's every step the code takes" story, with links to the files.
- **How it fits:** what earlier pieces it uses, and what later phases will build on it.
- **What's next:** the next substep, and why it comes next.

So by the end of a phase, its doc is a complete, ordered explanation of everything in it.

When a phase is finished:
1. Tick it off in the table above.
2. Update [ARCHITECTURE.md](ARCHITECTURE.md) if anything changed shape.

## How the code is written

This is also a learning project, so the code has to read like an explanation.

- **Names say what things are.** `inboxItem`, `startTurn`, `computerHub`, not `mgr`, `ctx2`, `handleIt`.
- **Small files, one job each.** If a file needs a table of contents, split it.
- **Top-down.** The important function first, helpers below it.
- **Every file starts with a comment** saying what it is for and how it fits. Inside, comments explain *why*, not what.
- **No clever code.** Write it the way a person would explain it, one step per line:
  - full names, never short aliases (`providerCredential`, not `t`);
  - named intermediate variables instead of packing parse + cast + decrypt into one expression;
  - `if` / `else` with early returns instead of nested ternaries;
  - plain `async` / `await`; no promise-chain tricks like `.then(fn, fn)`;
  - no helper lambdas or generics squeezed inside other functions;
  - a boring `for` loop beats a dense chain of `reduce`s.
  If a line needs reading twice, rewrite it.
- **The same shape for every feature:** `schema (db) → service (core) → route (server) → screen (client)`. Once you've read one feature, you can read them all.
- **`userId` comes first.** Every core function that touches user data takes `userId` as its first argument, and every query filters by it.
- **Tests read like specs:** `it("does not let one user see another user's sign-in")`.
- **UI is Opaline only.** If a component is missing, it gets added to Opaline UI (`~/solin/opaline-ui`) first, then used here.

---

## Phase 1 — Foundation

✅ **Done.** 📖 [docs/phase-1-foundation.md](docs/phase-1-foundation.md) explains every substep.

Anyone can create an account, sign in from the desktop or web app, connect providers with an API key or a ChatGPT / Claude / Copilot subscription, and pick a default model.

| Substep | What |
|---|---|
| 1.1 Monorepo | pnpm workspaces, Turborepo, TypeScript, Biome, Vitest |
| 1.2 Database | SQLite + Drizzle, migrations on startup |
| 1.3 Accounts | Better Auth: open sign-up, bearer tokens, per-user isolation |
| 1.4 Server | Hono: config, routes, `requireUser`, validation, errors |
| 1.5 Vault & API keys | AES-256-GCM, pi's `CredentialStore`, one store per user |
| 1.6 Models | pi's provider catalog, per-user models, default model |
| 1.7 Subscriptions | OAuth (PKCE, device code) as pollable state |
| 1.8 Apps | one React UI (Opaline), desktop (Electron) and web shells |

**What you learned:** monorepos, password hashing, sessions vs bearer tokens, multi-user isolation, middleware, encryption at rest, interfaces as swap points, OAuth, Electron's process model, CORS.

---

## Phase 2 — Agents

🚧 **In progress.** 📖 [docs/phase-2-agents.md](docs/phase-2-agents.md) explains each finished substep.

**Goal:** each user can create agents like "Researcher" or "Coder". An agent has a name, a job, a model, and its own SOUL.md / USER.md / MEMORY.md, all stored in the server's database. No chatting yet.

**You'll see:** Home lists *your* agents as cards. "New agent" asks for a name, what it does, and a model. Opening an agent shows its profile and lets you read and edit its `SOUL.md`, `USER.md` and `MEMORY.md`. Another user signing in sees only their own agents.

| Substep | What gets coded |
|---|---|
| 2.1 Agent table | `packages/db/src/schema/agents.ts`: id, **userId**, name, job, provider, model, status, createdAt, plus a migration. |
| 2.2 Agent files | `agent_file` table + `core/agents/files.ts`: SOUL.md / USER.md / MEMORY.md as rows, 100 KB max each. |
| 2.3 Templates | `core/agents/templates/`: starter SOUL.md / USER.md / MEMORY.md filled with name and job. |
| 2.4 Agent service | `core/agents/service.ts`: create, list, get, update, remove. Creates the agent and its three files in **one transaction**. Tests for isolation between users. |
| 2.5 Agent routes | `routes/agents.ts`: `GET/POST /api/agents`, `GET/PATCH/DELETE /api/agents/:id`, `GET/PUT /api/agents/:id/files/:name`. API tests. |
| 2.6 Agents on Home | Client: agent cards, empty state, `NewAgentDialog`. |
| 2.7 Agent page | Client: profile, model picker, file editor for SOUL/USER/MEMORY. Opaline additions if needed (e.g. a markdown editor). |

**Decisions**
- **Everything in the database, on the server.** The agent's "files" are rows in an `agent_file` table, not files on a disk. One thing to back up, one transaction to create an agent with its files, no file paths to attack, and it works when the server runs as several instances.
- **Transactions.** Creating an agent inserts four rows (the agent + three files). A transaction makes that all-or-nothing.
- **IDs.** Random, time-sortable IDs (UUIDv7), so renaming never breaks anything and IDs reveal nothing about other users.

**What you'll learn:** data modelling, ownership and authorization ("can *this* user touch *this* agent?"), REST resource design, transactions, unique constraints, migrations.

**Done when:** two users can each create, rename and delete their own agents, edit their files, and never see each other's.

---

## Phase 3 — Chat

**Goal:** talk to an agent. Its reply streams in word by word, with thinking shown live. You can stop it mid-reply. This is the heart of the app and the biggest phase.

**You'll see:** a chat thread on the agent page (Opaline `AgentThread`). Text streams in, thinking is collapsible, and a Stop button works. Close the app mid-reply, reopen it, and the reply is still there and still streaming.

| Substep | What gets coded |
|---|---|
| 3.1 Protocol | `packages/protocol` *(new)*: every shape that crosses a wire. Events (`run.started`, `text.delta`, `thinking.delta`, `run.finished`, `agent.status`…) and commands (`sendMessage`, `stop`). Replaces the hand-copied types in `client/src/lib/client.ts`. |
| 3.2 Runtime | `packages/runtime` *(new)*: **swap point #1**. `interface AgentRuntime { run(input): AsyncIterable<RuntimeEvent> }` and `PiRuntime` wrapping `pi-agent-core`. Nothing else imports pi's agent directly. |
| 3.3 Chats & event log | `db/schema/chats.ts`, `events.ts`: chats per agent, plus an append-only event log, the source of truth for every message and step. |
| 3.4 Event bus | `core/bus.ts`: save an event, *then* push it to listeners, filtered so a user only ever receives their own events. |
| 3.5 Inbox | `core/agents/inbox.ts`: one queue per agent, deduped by `nonce`, processed one at a time. |
| 3.6 Runner | `core/agents/prompt.ts` + `runner.ts`: take inbox item → build prompt (SOUL + USER + MEMORY + history) → `runtime.run()` → events → bus → status. |
| 3.7 Routes + SSE | `POST /api/chats/:id/messages`, `GET /api/chats/:id/events` (**SSE**, resumes with `Last-Event-ID`), `POST /api/runs/:id/stop`. |
| 3.8 Chat UI | `useEventStream()`, events → thread state → `AgentThread`. Stop button. |

**Decisions**
- **SSE to clients, not WebSocket.** Server → client is one direction; SSE is plain HTTP, reconnects by itself and resumes from the last event ID. Commands go the other way as normal `POST`s.
- **Save first, then stream.** If the server crashes mid-reply, what you saw is what's in the DB. Live view and history are the same data.
- **Our own event types, not pi's.** pi's events are mapped into ours at the edge; otherwise pi leaks into the UI and the swap point is fake.
- **Cancellation all the way down** with `AbortSignal`: Stop → route → runner → runtime → the HTTP call to the model.
- **Many users at once.** Each agent has its own queue, so one user's long task never blocks another's.

**What you'll learn:** streaming (SSE vs WebSocket vs polling), async iterators, event sourcing (lite), idempotency keys, queues, cancellation, how an LLM agent loop works, context windows.

**Done when:** you can chat with any of your agents on any connected model, stop it mid-reply, refresh without losing anything, and two open windows show the same live stream.

---

## Phase 4 — Memory & skills

**Goal:** agents get better over time. They remember things about their user and their work, and can pick up reusable skills.

**You'll see:** tell an agent "I prefer short answers" and it writes that to `USER.md`. You see an "updated memory" step in the chat, and next week it still remembers. Skills you add get used when relevant.

| Substep | What gets coded |
|---|---|
| 4.1 Tools package | `packages/tools` *(new)*: `ToolDef { name, description, params, risk, run(args, ctx) }` + registry. `ctx` carries `userId` and `agentId`, so tools can only reach their own user's things. |
| 4.2 Tools in pi | `runtime/pi/tools.ts`: our `ToolDef` → pi's tool format. |
| 4.3 Tool cards | Client: tool steps render as cards in the thread. |
| 4.4 Memory tools | `memory_read`, `memory_update` with size limits on USER.md / MEMORY.md. |
| 4.5 Skills | `skill_list`, `skill_read`: skill index in the prompt, full body loaded on demand. Per-user skill library. |
| 4.6 Skills UI | Add / edit skills for an agent or for all your agents. |

**Decisions**
- **Memory as plain text files (rows in the database), not a vector DB.** Readable, editable by you, and enough for a team of agents. Search can come later if it's ever needed.
- **Progressive disclosure for skills:** name + description always in the prompt, body only when used.

**What you'll learn:** tool calling (JSON schemas, how a model picks tools), prompt budgeting, long-term memory design.

**Done when:** agents keep facts across chats, you can see and edit what they remember, and a skill you drop in gets used.

---

## Phase 5 — Computers

**Goal:** each agent gets a real machine: your Mac, or a Docker container. It runs commands and edits files there, and you watch the output stream live.

**You'll see:** a Computers page with *your* computers. "Add this Mac" shows a pairing code; you run `o-computer connect <server> --code 1234` and it appears online. "New Docker computer" spins one up. Assign a computer to an agent, ask it to build something, and watch the shell output line by line.

| Substep | What gets coded |
|---|---|
| 5.1 Computer table + pairing | `db/schema/computers.ts` (owned by a **userId**), `core/computers/pairing.ts`: short-lived code → long-lived computer token (stored hashed). |
| 5.2 Daemon | `apps/computer` *(new)*: dials out over WebSocket, says hello (OS, shell, workspace), reconnects with backoff. |
| 5.3 Hub | `core/computers/hub.ts`: online-computer registry, request/response with IDs and timeouts. A computer only ever serves its own user's agents. |
| 5.4 Exec + files | Daemon handlers: run commands in the right shell and stream output; read/write/list inside the workspace only (`sandbox.ts`). |
| 5.5 Computer tools | `shell`, `read_file`, `write_file`, `edit_file`, `list_dir` via the hub. |
| 5.6 Docker provider | `packages/providers` *(new)*: **swap point #2**, `ComputerProvider { create, start, stop, destroy }` + Dockerfile with the daemon baked in. |
| 5.7 Computers UI | Computers page, pairing dialog, computer picker on the agent, live terminal output in tool cards. |

**Decisions**
- **The daemon dials out.** Computers sit behind NAT and firewalls; the server doesn't. The same design covers laptops, Docker and cloud sandboxes.
- **The computer never sees LLM keys.** It only runs what the server asks.
- **One protocol for every computer:** native, Docker and Daytona differ only in *how the machine is created*.

**What you'll learn:** WebSockets, RPC over messages, reconnect with backoff, spawning processes and streaming output, path traversal, containers, token pairing.

**Done when:** an agent can build and run a small project on your Mac or in Docker, output streams live, it can't touch anything outside its workspace, and nobody else's agents can use your computer.

---

## Phase 6 — Messaging

**Goal:** your agents talk to each other, the Grok Bot way.

**You'll see:** ask your "Chief of Staff" agent to plan a launch; it messages your "Researcher" and "Writer", each works, and the replies come back. Group chats with you plus several of your agents, where they answer when @mentioned. Every agent-to-agent message is visible.

| Substep | What gets coded |
|---|---|
| 6.1 Directory | `list_agents` tool: the agent's teammates (same user only). |
| 6.2 Direct messages | `send_message(to, text)` → the target's inbox, tagged with the sender. Replies route back. |
| 6.3 Loop guard | Hop count per message chain + per-agent rate limit. |
| 6.4 Group chats | Members, who answers (@mention or coordinator), `post_to_group`. |
| 6.5 Shared files | files shared between your agents for hand-offs, stored in the database like agent files. |
| 6.6 Messaging UI | Group chats, "from Researcher" badges, a view of who's talking to whom. |

**Decisions**
- **Everything is an inbox message.** From you, from another agent, or from a routine: same runner, no special cases.
- **The user is the boundary.** `send_message` can only resolve agents with the same `userId`.

**What you'll learn:** the actor model (each agent is an actor with a mailbox), coordinator/specialist patterns, preventing feedback loops.

**Done when:** a coordinator splits a task across two specialists and assembles the result, and a runaway loop is stopped by the guard.

---

## Phase 7 — Sentinel & approvals

**Goal:** risky actions wait for your OK. Inspired by Meta Muse.

**You'll see:** an agent wants to run `rm -rf build/` or send an email. The chat shows an approval card (what, why, risk level) with Allow / Deny. The agent waits, then carries on. It also works if you answer an hour later, after a server restart.

| Substep | What gets coded |
|---|---|
| 7.1 Policy | `core/sentinel/policy.ts`: tool risk + arguments → `allow`, `deny`, `ask`. |
| 7.2 Approvals table | `db/schema/approvals.ts`, owned by the agent's user. |
| 7.3 Pause & resume | `core/sentinel/approvals.ts`: save the request, emit `approval.requested`, resume the turn from the event log on answer. |
| 7.4 Approval UI | Approval card + pending badge. |

**Decisions:** a paused turn must survive restarts (saved, not a promise in memory). Default to **ask** for anything outbound or destructive.

**What you'll learn:** human-in-the-loop design, policy engines, durable workflows, threat modelling for agents (prompt injection, data leaks).

**Done when:** destructive and outbound actions always stop for approval, and approvals survive a restart.

---

## Phase 8 — Routines

**Goal:** agents work without being asked: "every morning summarise my GitHub notifications".

| Substep | What gets coded |
|---|---|
| 8.1 Routines table | trigger (cron / webhook), prompt, `nextRunAt`, owned by the agent's user. |
| 8.2 Scheduler | wakes due routines → message into the agent's inbox. |
| 8.3 Webhooks | a secret URL per routine → inbox. |
| 8.4 Routines UI | editor with a readable schedule ("every weekday at 9:00"). |

**Decisions:** routines are just inbox messages (same runner, tools and Sentinel). After downtime, a missed run runs once, not ten times.

**What you'll learn:** cron, time zones, catch-up policies, webhook security.

**Done when:** a daily routine runs reliably, survives restarts without double-running, and a webhook triggers an agent.

---

## Phase 9 — Cloud computers & hosting

**Goal:** the control plane runs in the cloud and agents run on cloud sandboxes, so everything works with your laptop closed, for every user.

| Substep | What gets coded |
|---|---|
| 9.1 Daytona provider | create a sandbox from our image; the daemon dials home like everywhere else. |
| 9.2 E2B provider | same for E2B. |
| 9.3 Idle stop | auto-stop idle sandboxes to save money. |
| 9.4 Deploy the server | Dockerfile, HTTPS, secrets from env, backups. |
| 9.5 Postgres (optional) | swap SQLite for Postgres when many users share one server. |
| 9.6 Limits | per-user quotas and rate limits. |

**What you'll learn:** deployment, TLS, cloud sandboxes, SQLite vs Postgres, backups, running a service for many users.

**Done when:** you can close your laptop and agents keep working, for every user on the server.

---

## Phase 10 — Everywhere

Polish and reach. Independent pieces, in any order; each becomes its own substep.

| Piece | What it is | What you'll learn |
|---|---|---|
| **Mobile app** | Expo app sharing logic with `packages/client`; push notifications for approvals. | React Native, push notifications. |
| **Live computer view** | Watch an agent's screen / terminal live. | Streaming, xterm, PTYs. |
| **Browser for agents** | Agents browse the web on their computer. | Playwright, automation safety. |
| **Connectors (MCP)** | Gmail, GitHub, Calendar… with credentials in the user's vault. | Model Context Protocol, third-party OAuth. |
| **Vault for logins** | Agents use website logins without seeing passwords. | Secret injection. |
| **Passkeys** | Sign in without passwords. | WebAuthn. |
| **Traces** | Every model call, token count and cost (Langfuse). | LLM observability. |
| **Desktop release** | Signed, auto-updating builds for Mac / Windows / Linux. | Code signing, auto-update. |
