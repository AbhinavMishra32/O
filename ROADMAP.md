# Roadmap

How O gets built, one phase at a time. [ARCHITECTURE.md](ARCHITECTURE.md) says **what** we're building; this file says **in what order**, **what gets coded** in each step, and **what you'll learn**.

O is a **multi-user** platform: one server (the control plane) serves everyone. Each user has their own keys, settings and agents. You might have 5 agents talking to each other; someone else has their own 10. Every phase is built with that in mind.

| # | Phase | You can… | Status |
|---|---|---|---|
| 1 | [Foundation](#phase-1--foundation) | create an account, connect models (keys or subscriptions) | ✅ done |
| 2 | [Agents](#phase-2--agents) | create named agents with a soul | ✅ done |
| 3 | [Chat](#phase-3--chat) | talk to an agent and watch it think live | next |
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

✅ **Done.** 📖 [docs/phase-2-agents.md](docs/phase-2-agents.md) explains every substep.

**Goal:** each user can create agents like "Researcher" or "Coder". An agent is a **definition**: a name, a description, instructions (its system prompt) and a model. Each agent also has a **memory store**: documents it keeps for itself. Everything lives in the server's database. No chatting yet.

**You'll see:** Home lists *your* agents as cards. "New agent" asks for a name, a description, instructions and a model; you write all of it. Opening an agent lets you edit its profile and instructions, browse and edit its memory, or delete it. Another user sees only their own agents.

| Substep | What got built |
|---|---|
| 2.1 Agent table | `agent` table, owned by a user, unique name per user. |
| 2.2 Agent service | `core/agents/service.ts`: create, list, get, update, remove, all checked against the owner. |
| 2.3 Agent routes | `GET/POST /api/agents`, `GET/PATCH/DELETE /api/agents/:id`. |
| 2.4 Agents on Home | cards and a New agent dialog. |
| 2.5 Agent page | profile, instructions and delete. |
| 2.6 Agents as definitions | after researching OpenAI, Anthropic, Mastra, LangGraph, Letta and pi: no status on the agent, `description` + `instructions` fields, a memory store instead of fixed SOUL/USER/MEMORY files, nothing pre-written. |
| 2.7 Memory store | `memory` table, `core/agents/memory.ts`, `/api/agents/:id/memory`, the Memory card. |

**Decisions**
- **An agent is a definition, not a process.** Status lives on runs (Phase 3), never on the agent. That's how every framework we looked at does it.
- **Instructions vs memory.** You write the instructions; the agent writes its memory (from Phase 4). They're separate on purpose.
- **Everything in the database, on the server.** One thing to back up, no file paths to attack, works when the server runs as several instances.
- **Unique names per user,** because agents will message each other by name.

**What you learned:** data modelling, ownership and authorization, REST resource design, unique constraints and races, migrations (including a hand-written one), and how the industry models agents.

---

## Phase 3 — Chat

**Goal:** talk to an agent. Its reply streams in word by word, with thinking shown live. You can stop it mid-reply. This is the heart of the app and the biggest phase.

**You'll see:** a chat thread on the agent page (Opaline `AgentThread`). Text streams in, thinking is collapsible, and a Stop button works. Close the app mid-reply, reopen it, and the reply is still there and still streaming.

| Substep | What gets coded |
|---|---|
| 3.1 Protocol | `packages/protocol` *(new)*: every shape that crosses a wire. Events (`run.started`, `text.delta`, `thinking.delta`, `run.finished`…) and commands (`sendMessage`, `stop`). Replaces the hand-copied types in `client/src/lib/types.ts`. |
| 3.2 Runtime | `packages/runtime` *(new)*: **swap point #1**. `interface AgentRuntime { run(input): AsyncIterable<RuntimeEvent> }` and `PiRuntime` wrapping `pi-agent-core`. Nothing else imports pi's agent directly. |
| 3.3 Sessions, runs & event log | `session` (one conversation with an agent), `run` (one turn, with status `queued → running → completed / failed / cancelled`), and an append-only `event` log, the source of truth for every message and step. "Is this agent busy?" = does it have a running run. |
| 3.4 Event bus | `core/bus.ts`: save an event, *then* push it to listeners, filtered so a user only ever receives their own events. |
| 3.5 Inbox | `core/agents/inbox.ts`: one queue per agent, deduped by `nonce`, processed one at a time. |
| 3.6 Runner | `core/agents/prompt.ts` + `runner.ts`: take inbox item → build context (instructions + memory + history) → `runtime.run()` → events → bus → run status. |
| 3.7 Agent versions | every change to an agent's definition saves a version; each run records which version it ran. Archive instead of delete once agents have history. Thinking level per agent. |
| 3.8 Routes + SSE | `POST /api/sessions/:id/messages`, `GET /api/sessions/:id/events` (**SSE**, resumes with `Last-Event-ID`), `POST /api/runs/:id/stop`. |
| 3.9 Chat UI | `useEventStream()`, events → thread state → `AgentThread`. Stop button. "Working…" on the agent's card while a run is going. |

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

**You'll see:** tell an agent "I prefer short answers" and it writes that into its memory (say, `user.md`). You see a "memory" step in the chat, the document appears on its Memory card, and next week it still remembers. Skills you add get used when relevant.

| Substep | What gets coded |
|---|---|
| 4.1 Tools package | `packages/tools` *(new)*: `ToolDef { name, description, params, risk, run(args, ctx) }` + registry. `ctx` carries `userId` and `agentId`, so tools can only reach their own user's things. |
| 4.2 Tools in pi | `runtime/pi/tools.ts`: our `ToolDef` → pi's tool format. |
| 4.3 Tool cards | Client: tool steps render as cards in the thread. |
| 4.4 Memory tools | Anthropic-style memory tool over the agent's memory store: `view`, `create`, `str_replace`, `insert`, `delete`, `rename`. The list of documents goes in the context; contents are read on demand. |
| 4.5 Skills | `skill_list`, `skill_read`: skill index in the prompt, full body loaded on demand. Per-user skill library. |
| 4.6 Skills UI | Add / edit skills for an agent or for all your agents. |

**Decisions**
- **Memory as documents the agent edits (rows in the database), not a vector DB.** The same model as Anthropic's memory tool, Managed Agents memory stores and Deep Agents' `/memories/`. Readable, editable by you, and enough for a team of agents. Search can come later if it's ever needed.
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
| 6.5 Shared memory | a memory store owned by you that several of your agents can read (and optionally write): hand-offs and shared facts, like Managed Agents memory stores and Letta shared blocks. |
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
