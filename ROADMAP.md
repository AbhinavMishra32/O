# Roadmap

How O gets built, one phase at a time. [ARCHITECTURE.md](ARCHITECTURE.md) says **what** we're building; this file says **in what order**, **what gets coded** in each step, and **what you'll learn**.

O is a **multi-user** platform: one server (the control plane) serves everyone. Each user has their own keys, settings and agents. You might have 5 agents talking to each other; someone else has their own 10. Every phase is built with that in mind.

| # | Phase | You can… | Status |
|---|---|---|---|
| 1 | [Foundation](#phase-1--foundation) | create an account, connect models (keys or subscriptions) | ✅ done |
| 2 | [Agents](#phase-2--agents) | create agents: name, description, instructions, model, memory | ✅ done |
| 3 | [Chat](#phase-3--chat) | talk to an agent and watch it think live | next |
| 4 | [Memory & skills](#phase-4--memory--skills) | agents remember you and learn skills | |
| 5 | [Computers](#phase-5--computers) | give each agent a machine to work on | |
| 6 | [Messaging](#phase-6--messaging) | your agents talk to each other | |
| 7 | [Sentinel & vault](#phase-7--sentinel-approvals--vault) | approve risky actions; agents sign in without seeing passwords | |
| 8 | [Routines](#phase-8--routines) | agents wake up on their own | |
| 9 | [Hosting](#phase-9--hosting) | the server in the cloud, for many users | |
| 10 | [Everywhere](#phase-10--everywhere) | phone app, live computer view, connectors | |

---

## How a phase gets built

**Each phase is split into substeps. Each substep is one commit** (5–10 per phase), pushed to `main`.

1. **Skeleton first (substep N.0).** Every type and interface of the phase goes into its real file, with bodies that throw "not built yet", a header in each file saying what it uses and what uses it, and a diagram in the phase doc. It's the map of the phase, and the cheapest moment to change its shape.
2. **Then one substep at a time.** Tests first (they read like the spec), then the code, then its section in the phase doc. Each substep is reviewed before it's committed.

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

- **Least code that's still right.** This is production code, not a toy, but the simplest design that does the job properly wins. Reuse what exists (our code or a solid library) before writing new code. Don't split one job into three classes. Add machinery (leases, Redis, workers, caches) in the phase that actually needs it, not before.
- **Names say what things are.** `queuedRun`, `startRun`, `computerHub`, not `mgr`, `ctx2`, `handleIt`.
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

**The model** (the same in Anthropic Managed Agents, OpenAI, Letta, LangGraph, pi):
```
agent (definition) → chat (one conversation) → run (one turn, has the status) → events (what happened, in order)
```

| Substep | What gets coded |
|---|---|
| 3.0 Skeleton | Every type and interface of the phase in its real file, bodies that throw "not built yet", and a diagram of how they connect ([phase doc](docs/phase-3-chat.md)). Nothing runs yet; this is the map. |
| 3.1 Runtime | `core/runtime`: **swap point #1**. `AgentRuntime.run(input, signal): AsyncIterable<RuntimeEvent>` and `PiRuntime` on `@earendil-works/pi-agent-core` (pi upgraded to 1.0.x). pi's events are turned into ours here and nowhere else. |
| 3.2 Chats | `chat` table, `ChatService` (create, list, rename, delete, messages), `/api/agents/:id/chats` routes. Owned by the user, like agents. |
| 3.3 Runs & events | `run` table (`queued → running → completed / failed / cancelled` + `stopReason`) and `event` table (auto-increment id). `RunService.enqueue` dedupes on the app's `clientMessageId`; `EventLog.save` / `after(lastId)`. |
| 3.4 Live stream | `EventLog` pushes after saving; text and thinking deltas go live only, kept per running run so a reconnect mid-reply catches up. `GET /api/stream`: one **SSE** stream per device, resumes with `Last-Event-ID`. |
| 3.5 Runner | Takes queued runs (one at a time per chat, many chats at once) → context (instructions + history; memory joins in Phase 4 with its tools) → `runtime.run()` → events → status. Stop aborts it all the way to the model request; the partial reply is kept. A run left `running` by a crash is marked failed at startup. **First real reply.** |
| 3.6 Chat UI | `packages/protocol` types in the client, `useStream()`, chat list + `AgentThread`, live text and thinking, Stop, "Working…" on the agent's card. |

**Decisions**
- **Status lives on the run, never on the agent.** "Is this agent busy?" = does it have a running run. From Letta's `RunStatus` + `stop_reason`.
- **Called "chat", not "session":** Better Auth already owns the `session` table, and the industry has no single word for it (session, thread, conversation).
- **One run at a time per chat; a message sent while it's busy waits in the queue.** LangGraph's default (`enqueue`); Anthropic queues them too. Different chats of the same agent run in parallel.
- **Save first, then push.** Finished messages are the record; word-by-word deltas are live only (Anthropic Managed Agents). If the server dies mid-reply, the database still holds everything that was finished.
- **SSE to clients, one stream per device.** Server → client is one direction; SSE is plain HTTP, reconnects by itself, and resumes from the last event id (LangGraph `Last-Event-ID`, Letta `seq_id`). Commands go the other way as normal `POST`s.
- **The run keeps going if the app disconnects.** Only Stop cancels it (OpenAI `/cancel`, Vercel AI SDK's warning that aborting the request doesn't stop the work).
- **AG-UI for messages and live events** (`@ag-ui/core`), the open standard for agent → UI streams: `TEXT_MESSAGE_*`, `REASONING_MESSAGE_*`, later `TOOL_CALL_*` and `RUN_FINISHED` with an interrupt for approvals. Each block of a reply is its own message with its own id. Shared through `packages/protocol`; pi stays behind `PiRuntime`, which speaks AG-UI.
- **Kept simple on purpose, added when needed:** runner leases and separate worker processes (Aegra, Phase 9), Redis for the live push (Phase 9), agent versions (when runs need to record which definition ran), context compaction (Phase 4).

**What you'll learn:** streaming (SSE vs WebSocket vs polling), async iterators, event logs, idempotency keys, queues, cancellation, how an LLM agent loop works, context windows.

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

**Goal:** each agent gets a real machine to work on: a **Daytona** cloud sandbox, or your own Mac. It runs commands and edits files there, and you watch the output stream live.

**You'll see:** a Computers page with *your* computers. "New cloud computer" creates a Daytona sandbox. "Add this Mac" shows a pairing code; you run `o-computer connect <server> --code 1234` and it appears online. Pick a computer for an agent, ask it to build something, and watch the shell output line by line.

**The brain stays on the server; the computer is only the hands** (Anthropic Managed Agents: brain / hands / session). API keys, memory and history never go to a computer.

| Substep | What gets coded |
|---|---|
| 5.1 Computer table + tokens | `computer` table (owned by a **userId**, with its `policy`), computer tokens stored hashed, pairing codes for your Mac. |
| 5.2 Daemon | `apps/computer` *(new)*: dials out over WebSocket, says hello (OS, capabilities), receives its **manifest** (policy, workspace), reconnects with backoff. From Coder's workspace agent. |
| 5.3 Hub | `core/computers/hub.ts`: online computers, request/response with ids and streamed replies. A computer only ever serves its own user's agents. |
| 5.4 Sandbox layer | Daemon: every command, **and every file operation**, goes through one `CommandSandbox`, built on Anthropic's `@anthropic-ai/sandbox-runtime` (Seatbelt on macOS, bubblewrap on Linux, network through a domain-allowlist proxy). If the sandbox can't start, nothing runs. |
| 5.5 Computer tools | `shell` (streamed, with stdin and signals), `read_file`, `write_file`, `edit_file`, `list_dir`, via the hub. A blocked folder or domain tells the agent, which can ask for access (an approval in Phase 7). |
| 5.6 Daytona provider | `packages/providers` *(new)*: **swap point #2**. `ComputerProvider.create(config) → Computer { start, stop, destroy, getInfo }` (Mastra's shape) and our image with the daemon baked in. Idle → stop (free, disk kept); next tool call → start. |
| 5.7 Computers UI | Computers page, pairing dialog, policy editor, computer picker on the agent, live terminal output in tool cards. |

**Decisions**
- **One sandbox layer for every computer.** Your Mac and Daytona run the same daemon and the same `CommandSandbox`; only the **policy** differs. The policy is saved on the computer in the database (it's remembered), and the server sends it to the daemon in the manifest. Only you can change it, in the UI; the agent never can.
- **Default policies:** Daytona starts as `external` (the VM is the wall; full access inside). Your Mac starts as `restricted`: reads and writes only in the folders you pick, `~/.ssh`, shell config and `.git/hooks` always protected, no network until you allow domains. You can change either: e.g. lock a Daytona box down too.
- **The policy is sandbox-runtime's own config** (`denyRead`, `allowRead`, `allowWrite`, `denyWrite`, `allowedDomains`, `deniedDomains`), the same tool Claude Code uses. Codex and Cursor do the same with Seatbelt / Landlock. Checking paths in the tools alone isn't enough: a script can open any file.
- **The daemon dials out.** Laptops sit behind NAT; the server doesn't. Coder does the same.
- **Providers only boot machines.** Commands, files and the browser go through our daemon, so a Mac, Daytona or your own sandbox service later all behave the same. A new provider is ~5 methods.

**What you'll learn:** WebSockets, RPC over messages, reconnect with backoff, spawning processes and streaming output, OS sandboxes (Seatbelt, bubblewrap), path traversal and symlinks, cloud sandboxes, token pairing.

**Done when:** an agent can build and run a small project on Daytona or on your Mac, output streams live, on your Mac it can't touch anything outside its folders, and nobody else's agents can use your computers.

---

## Phase 6 — Messaging

**Goal:** your agents talk to each other, the Grok Bot way.

**You'll see:** ask your "Chief of Staff" agent to plan a launch; it messages your "Researcher" and "Writer", each works, and the replies come back. Group chats with you plus several of your agents, where they answer when @mentioned. Every agent-to-agent message is visible.

| Substep | What gets coded |
|---|---|
| 6.1 Directory | `list_agents` tool: the agent's teammates (same user only). |
| 6.2 Direct messages | `send_message(to, text)` → a queued run in a chat with the target agent, tagged with the sender. Replies route back. |
| 6.3 Loop guard | Hop count per message chain + per-agent rate limit. |
| 6.4 Group chats | Members, who answers (@mention or coordinator), `post_to_group`. |
| 6.5 Shared memory | a memory store owned by you that several of your agents can read (and optionally write): hand-offs and shared facts, like Managed Agents memory stores and Letta shared blocks. |
| 6.6 Messaging UI | Group chats, "from Researcher" badges, a view of who's talking to whom. |

**Decisions**
- **Everything is a queued run.** A message from you, from another agent, or from a routine: same runner, no special cases.
- **The user is the boundary.** `send_message` can only resolve agents with the same `userId`.

**What you'll learn:** the actor model (each agent is an actor with a mailbox), coordinator/specialist patterns, preventing feedback loops.

**Done when:** a coordinator splits a task across two specialists and assembles the result, and a runaway loop is stopped by the guard.

---

## Phase 7 — Sentinel, approvals & vault

**Goal:** risky actions wait for your OK, on whichever device you're holding, and agents can sign in to your accounts (LinkedIn, Google…) **without ever seeing a password**. Inspired by Meta Muse and 1Password's agent autofill.

**You'll see:** an agent wants to post on LinkedIn or run `rm -rf build/`. An approval card (what, why, risk) appears on **every device you're signed in on**; you tap Allow on your phone and it disappears everywhere else. To sign in, the agent asks; you approve with Face ID / Touch ID; the login is typed straight into the agent's browser, and the agent only learns "signed in".

| Substep | What gets coded |
|---|---|
| 7.1 Sentinel | Every tool call passes `Sentinel.check` first → `allow`, `deny` (with a reason for the model) or `ask`. Risk levels per tool (OpenHands), three outcomes (Claude Agent SDK's `PreToolUse`). |
| 7.2 Approvals | `approval` table. Requests are typed per kind (Codex): command, action, sign-in, access. The run **ends** with `stopReason: requires_approval`; your answer starts a new run that continues (Letta, OpenAI `RunState`), so it survives restarts and hour-long waits. Decisions: approved, approved for this chat, denied, timed out. |
| 7.3 Devices | Each signed-in device registers a key pair; answers are signed with it. Approval cards stream to every device over `/api/stream`; the first answer wins. |
| 7.4 Approval UI | Approval card, pending badge, "allowed for this chat" rules. |
| 7.5 Vault | **End-to-end encrypted** logins, like Bitwarden: each item has its own key, locked by a key that exists only on your devices. The server stores locked boxes, URL and username included. You add logins only in the vault screen, never in chat. |
| 7.6 Browser + sign-in | A browser on the agent's computer, and a `Filler` in the daemon the agent can't reach. Sign-in flow: the filler makes a one-time key → approval card → your device finds the login, seals it to that key → the filler checks the **current page** really is that site (browser-use), types username, password and 2FA code, wipes them. The model sees `{ filled: true }`. Passkeys, CAPTCHAs, push-2FA → "Take over" (ChatGPT agent). |
| 7.7 Audit log | Who asked, what, which device answered. Never values. |

**Decisions**
- **Approval is a saved state, not a promise in memory.** Phone approvals can take minutes; servers restart.
- **Default to ask** for anything outbound or destructive, and for sign-ins.
- **The server can't read your logins.** Only your devices hold the vault key; approving *is* the moment one login is unlocked, for one filler, once.
- **Credentials are bound to their site.** The filler checks the page itself (not the AI), at typing time, so a prompt-injected page can't steal a login.
- **Prefer OAuth where a site offers it** (Google); LinkedIn doesn't offer it to normal apps, so it uses the filler.

**What you'll learn:** human-in-the-loop design, policy engines, durable workflows, end-to-end encryption (sealed boxes, key wrapping), threat modelling for agents (prompt injection, data leaks).

**Done when:** risky actions always stop for approval on any of your devices, approvals survive a restart, and an agent signs in to a real site without the password ever reaching the server or the model.

---

## Phase 8 — Routines

**Goal:** agents work without being asked: "every morning summarise my GitHub notifications".

| Substep | What gets coded |
|---|---|
| 8.1 Routines table | trigger (cron / webhook), prompt, `nextRunAt`, owned by the agent's user. |
| 8.2 Scheduler | wakes due routines → a queued run for the agent. |
| 8.3 Webhooks | a secret URL per routine → a queued run. |
| 8.4 Routines UI | editor with a readable schedule ("every weekday at 9:00"). |

**Decisions:** routines are just queued runs (same runner, tools and Sentinel). After downtime, a missed run runs once, not ten times.

**What you'll learn:** cron, time zones, catch-up policies, webhook security.

**Done when:** a daily routine runs reliably, survives restarts without double-running, and a webhook triggers an agent.

---

## Phase 9 — Hosting

**Goal:** the control plane runs in the cloud for many users, so everything works with your laptop closed. (Cloud *computers* are Daytona, from Phase 5.)

| Substep | What gets coded |
|---|---|
| 9.1 Deploy the server | Dockerfile, HTTPS, secrets from env, backups. |
| 9.2 Postgres | swap SQLite for Postgres when many users share one server. |
| 9.3 Workers | runners in separate processes: runs claimed with a lease, dead runners' runs requeued (Aegra / LangGraph workers); Redis for the live push. |
| 9.4 More providers | E2B, or your own sandbox service, behind the same `ComputerProvider`. |
| 9.5 Limits | per-user quotas and rate limits. |

**What you'll learn:** deployment, TLS, SQLite vs Postgres, queues and leases, backups, running a service for many users.

**Done when:** you can close your laptop and agents keep working, for every user on the server.

---

## Phase 10 — Everywhere

Polish and reach. Independent pieces, in any order; each becomes its own substep.

| Piece | What it is | What you'll learn |
|---|---|---|
| **Mobile app** | Expo app sharing logic with `packages/client`; push notifications for approval cards. | React Native, push notifications. |
| **Live computer view** | Watch an agent's screen / terminal live. | Streaming, xterm, PTYs. |
| **Connectors (MCP)** | Gmail, GitHub, Calendar… with credentials in the user's vault. | Model Context Protocol, third-party OAuth. |
| **Passkeys** | Sign in without passwords. | WebAuthn. |
| **Traces** | Every model call, token count and cost (Langfuse). | LLM observability. |
| **Desktop release** | Signed, auto-updating builds for Mac / Windows / Linux. | Code signing, auto-update. |
