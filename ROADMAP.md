# Roadmap

How O gets built, one phase at a time. [ARCHITECTURE.md](ARCHITECTURE.md) says **what** we're building; this file says **in what order**, **what gets coded** in each step, and **what you'll learn**.

O is a **multi-user** platform: one server (the control plane) serves everyone. Each user has their own keys, settings and agents. You might have 5 agents talking to each other; someone else has their own 10. Every phase is built with that in mind.

| # | Phase | You can… | Status |
|---|---|---|---|
| 1 | [Foundation](#phase-1--foundation) | create an account, connect models (keys or subscriptions) | ✅ done |
| 2 | [Agents](#phase-2--agents) | create agents: name, description, instructions, model, memory | ✅ done |
| 3 | [Chat](#phase-3--chat) | talk to an agent and watch it think live | ✅ done |
| 4 | [Tools & memory](#phase-4--tools--memory) | agents use tools and remember you in documents they write | ✅ done |
| 5 | [Computers](#phase-5--computers) | your agents get a cloud computer, and your Mac when you allow it | |
| 6 | [Messaging](#phase-6--messaging) | your agents talk to each other | |
| 7 | [Sentinel & vault](#phase-7--sentinel-approvals--vault) | approve risky actions; agents sign in without seeing passwords | |
| 8 | [Routines](#phase-8--routines) | agents wake up on their own | |
| 9 | [Hosting](#phase-9--hosting) | the server in the cloud, for many users | |
| 10 | [Everywhere](#phase-10--everywhere) | phone app, connectors | |
| 11 | [Advanced memory](#phase-11--advanced-memory) | agents remember everything, learn from experience, and it's measured on BEAM | ([design](docs/phase-11-advanced-memory.md)) |
| 12 | [Proactivity](#phase-12--proactivity) | agents react when something changes, and offer help before you ask | |

**Alongside the phases**, three plans that span many of them:

| Plan | What it is |
|---|---|
| [Memory architecture](docs/memory-architecture.md) | the memory O grows into: Markdown documents in Phase 4, the rest in Phase 11, proactivity in Phase 12; pluggable parts, swappable for mem0 / past.dev; released as its own repo |
| [Evals](docs/evals.md) | the benchmark harness and the benchmarks we run as O improves (BEAM, LongMemEval, π-Bench, Pare-Bench, OSWorld, AgentDojo), and later our own |
| [Brand & marketing](docs/brand-marketing.md) | the announcements while building, and how the videos get made |

## Aiming for state of the art

Not "a good agent": the best published result on benchmarks people already trust, announced as it happens. Each target is tied to the phase that makes it possible and to the [post](docs/posts.md) that announces it. Details of every benchmark are in [evals.md](docs/evals.md).

| Benchmark | What it shows | Best published (2026-10-09) | Our target | When | Post |
|---|---|---|---|---|---|
| **BEAM 10M** | memory over millions of tokens | 85.03%, past.dev (self-reported) | **90%+**, and ahead of past.dev and mem0 under the same harness | 11.10 | P8 |
| **LongMemEval-V2** | learning from past work | 72.5% accuracy (AgentRunbook-C); no LAFS entries yet | a positive LAFS gain: first on the leaderboard | Phase 11 (needs GPUs) | P10 |
| **π-Bench** | proactive personalization | proactivity 67.0 / completeness 67.6 (two different models) | **75%+ on both**, one configuration | Phase 12 | P13 |
| **Pare-Bench** | help nobody asked for | 42.1% success; 18.2% Success^4 | higher success with a low proposal rate | Phase 12 | P13 |
| **OSWorld 2.1** | real computer use | 20.6% on 2.0 (Opus 4.8, 500 steps) | best comparable result on 2.1, verified by the maintainers | Phase 5 | P11 |
| **AgentDojo** | prompt-injection security | results page stale; newer numbers only in papers | attack success near zero with utility kept high | Phase 7 | P12 |
| **Our own benchmark** | a month with one user | new | we set the bar, and publish it | after Phase 12 | P9, P14 |

**What we call state of the art, and what we don't:**
- Only full runs, on the official version, with the official grader and judge, several trials, published with their manifests so anyone can rerun them.
- Say exactly what was beaten: "the highest published score on BEAM-10M, answering with model X". A memory score depends on the answering model too, so it's always named.
- Never from dev-slice numbers, and never against a number we couldn't reproduce without saying so.
- If we don't beat it, we post the real number and what we learned. That's a post too.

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
- **UI is Opaline only.** If a component is missing, it gets added to Opaline (`packages/ui`) first, then used here.

---

## Phase 1 — Foundation

✅ **Done.** 📖 [docs/phase-1-foundation.md](docs/phase-1-foundation.md) explains every substep.

Anyone can create an account, sign in from the desktop or web app, connect providers with an API key or a ChatGPT / Claude / Copilot subscription, and pick a default model.

| Substep | What |
|---|---|
| 1.1 Monorepo | pnpm workspaces, Turborepo, TypeScript, Biome, Vitest |
| 1.2 Database | Drizzle, migrations on startup. SQLite at first, Postgres since 3.7 |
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
| 3.7 Keeps going *(added after 5.7)* | Postgres (9.2, early). A run cut off by a restart goes on; a busy model is asked again, then later through a pg-boss job. Long chats are summarized. What you write while the agent works steers it, or waits for the reply to end; Stop gives it back. |
| 3.8 Current models *(added after 3.7)* | Each provider's live model list from pi.dev and release dates from models.dev, checked every 4 hours: new models show up without an update, the newest first. |

**Decisions**
- **Status lives on the run, never on the agent.** "Is this agent busy?" = does it have a running run. From Letta's `RunStatus` + `stop_reason`.
- **Called "chat", not "session":** Better Auth already owns the `session` table, and the industry has no single word for it (session, thread, conversation).
- **One run at a time per chat; a message sent while it's busy waits in the queue.** LangGraph's default (`enqueue`); Anthropic queues them too. Different chats of the same agent run in parallel.
- **Save first, then push.** Finished messages are the record; word-by-word deltas are live only (Anthropic Managed Agents). If the server dies mid-reply, the database still holds everything that was finished.
- **SSE to clients, one stream per device.** Server → client is one direction; SSE is plain HTTP, reconnects by itself, and resumes from the last event id (LangGraph `Last-Event-ID`, Letta `seq_id`). Commands go the other way as normal `POST`s.
- **The run keeps going if the app disconnects.** Only Stop cancels it (OpenAI `/cancel`, Vercel AI SDK's warning that aborting the request doesn't stop the work).
- **AG-UI for messages and live events** (`@ag-ui/core`), the open standard for agent → UI streams: `TEXT_MESSAGE_*`, `REASONING_MESSAGE_*`, later `TOOL_CALL_*` and `RUN_FINISHED` with an interrupt for approvals. Each block of a reply is its own message with its own id. Shared through `packages/protocol`; pi stays behind `PiRuntime`, which speaks AG-UI.
- **Kept simple on purpose, added when needed:** runner leases and separate worker processes (Aegra, Phase 9), Redis for the live push (Phase 9), agent versions (when runs need to record which definition ran).

**What you'll learn:** streaming (SSE vs WebSocket vs polling), async iterators, event logs, idempotency keys, queues, cancellation, how an LLM agent loop works, context windows.

**Done when:** you can chat with any of your agents on any connected model, stop it mid-reply, refresh without losing anything, and two open windows show the same live stream.

---

## Phase 4 — Tools & memory

**Goal:** agents can use tools, and remember you in Markdown documents they write themselves. Only this one kind of memory is built now, **on the full memory contract**: the parts that come in [Phase 11](#phase-11--advanced-memory) plug into it without reshaping anything.

✅ **Done.** 📖 [docs/phase-4-memory.md](docs/phase-4-memory.md) explains every substep.

**You'll see:** tell one agent "I prefer short answers" and you see "Updating USER.md" in the chat as it writes that into `USER.md`. Next week, all your agents still know. The Memory page shows every document, who changed what and when, and lets you edit or roll back.

| Substep | What gets coded |
|---|---|
| 4.0 Skeleton | `packages/memory` *(new, swap point #3)*: the whole contract (`MemoryPart`, `MemoryItem`, `RecallQuery`, `Memory`, `assemble`, and the `Journal` / `MemoryModel` interfaces Phase 11 needs), and the core-documents part. It imports only `@app/db`, never core, so it can be replaced, or released as its own repo. In core: `tools/` and `memory/create-memory.ts`. Bodies throw "not built yet". Phase doc with the diagram ([phase-4-memory.md](docs/phase-4-memory.md)). |
| 4.1 Tools | `core/tools`: `ToolDef { name, description, params, risk, run(args, ctx) }`; `ctx` carries `userId` and `agentId`, so tools only reach their own user's things. `runtime/pi-tools.ts` turns them into pi tools; tool calls stream as AG-UI `TOOL_CALL_*` and are saved as messages. |
| 4.2 Tool words | Every call shown in words that change tense ("Finding…" → "Found…"), made on the server: from the tool's own `activity(args)`, or from `activity` / `activity_done` arguments the model writes first. Streamed as AG-UI `CUSTOM tool.activity` from the first letters; saved in the message's metadata. |
| 4.3 Core documents | 2.7's `memory` table becomes `memory_document` + `memory_document_version`. Shared by all your agents: `USER.md`, `GOALS.md`, `PROJECTS.md`, `PEOPLE/`; private to one: `agent/AGENT.md` and anything under `agent/`. Facts, preferences, inferences and goals in their own sections. Every write is a version, with who and why. 2.7's documents move into each agent's private folder. |
| 4.4 Memory in the turn | The memory tool, Anthropic's shape: `view`, `create`, `str_replace`, `insert`, `delete`, `rename`. `Memory.recall` before each turn: the documents pinned in the system prompt within a budget; what doesn't fit (and `PEOPLE/`) listed by name, read on demand. |
| 4.5 Memory UI | Memory page: every document, shared and per agent; edit (refused if an agent wrote a newer version meanwhile), history as diffs with who and which chat, restore, take text out (redact), delete. Replaces the Memory card. |

**Decisions**
- **The full contract now, one part now.** Every interface Phase 11 needs exists from 4.0, so later only parts get added; nothing gets reshaped, and nothing built here gets worse.
- **One interface, `MemoryPart`.** Our memory is a set of parts; mem0 or past.dev will be a part too. Which parts are on is configuration.
- **Memory is its own package, importing only `@app/db`.** Its tables still live in `packages/db` like every other table.
- **Markdown documents the agent edits**, the model of Anthropic's memory tool, Managed Agents memory stores and Letta's memory blocks: readable, editable by you, and a tool shape models already know.
- **Shared by default.** The user is the boundary; telling one agent is telling all of them. Only `agent/` is private.
- **Versions, not overwrites.** Every edit is kept with who and why; you can always roll back.
- **Recall never blocks a reply.** If it fails, the agent answers without memory and the error is logged.
- **Tools live in core**, since every tool calls a core service; a package once something outside core defines tools (MCP, Phase 10).

**What you'll learn:** tool calling (JSON schemas, how a model picks tools), prompt budgeting and caching, versioned documents, designing an interface for parts that don't exist yet.

**Done when:** an agent writes to its memory with a tool you can watch in the chat, all your agents know what one was told, you can see, edit and roll back every document, and the memory contract is ready for Phase 11.

---

## Phase 5 — Computers

**Goal:** your agents get a real computer to work on: a **cloud computer** of your own that keeps working with your laptop closed, and, when you allow it, **your Mac**. They run commands, edit files and use a browser; you watch live and can take over. Modelled on xAI's Grok Bot, Meta Muse and OpenAI's Dots ([research](docs/phase-5-computers.md#what-real-products-do)).

**You'll see:** a Computers page with your cloud computer (running, stopped, starting) and your desktops. Ask an agent to build something or look something up: its shell output streams line by line, and you can open its browser tab and watch it click through a site. When it hits a password or a 2FA code, it asks you to take over; you type it, hand back, and it carries on. Ask it to use a file on your Mac and the desktop app asks you to approve that exact command.

**Computers belong to you, not to an agent.** Any of your agents can use any of your computers; nobody else's agents can reach them. The brain stays on the server (Anthropic Managed Agents: brain / hands / session): API keys, memory and history never go to a computer.

| Substep | What gets coded |
|---|---|
| 5.0 Skeleton | Every type in its file: the computer protocol, `MachineProvider`, the hub, the service, the tools; bodies throw "not built yet". |
| 5.1 Computer table | `computer` table: owned by a **userId**, `kind` cloud or desktop. One cloud computer per user, made on first use. Cloud computers get a token (stored hashed); desktops connect with your signed-in session. |
| 5.2 Computer program | `packages/computer`: dials out to the server over WebSocket, says hello (OS, what it can do), answers requests, streams output, reconnects with backoff. One program for every computer; `apps/computer` runs it in the cloud, the desktop app runs it on your Mac. |
| 5.3 Hub | `core/computers/hub.ts`: the computers online now, request/response with ids, streamed replies, Stop. A computer only ever serves its own user. |
| 5.4 Cloud provider | `packages/machines`: **swap point #2**. `MachineProvider { create, start, stop, destroy, info }`. Docker for development first; then **Daytona** (chosen: its stop and start keep the disk, which is Grok Bot's persistent computer). A persistent disk; stopped when idle (disk kept), started on the next tool call; reset from the image. |
| 5.5 Shell and files | Tools: `shell` (streamed, Stop kills it), `read_file`, `write_file`, `edit_file`, `list_dir`, on the cloud computer by default or on a desktop you name. |
| 5.6 Browser | **Each agent has its own browser** on the cloud computer (a Chromium context: its own tabs, so agents browse in parallel, like Hark), and a `browser` tool (navigate, click, type, scroll, key, tabs; every action ends with a screenshot). **One shared cookie jar**: a sign-in or sign-out in one agent's browser reaches all of them. The jar is kept **in the database, encrypted** with a server key, and on the computer only in the browser's memory. The agent's commands and files run as their own Linux user (`agent`), apart from the program that holds the jar, so agents use sign-ins but never see them. |
| 5.7 Watch and take over | The agent uses its browser by writing code (snapshots, not screenshots), one browser per chat. Live beside the chat, with the agent's cursor; Take over / Hand back at passwords, 2FA, CAPTCHAs and payments. A local browser to try it without Docker or E2B, and end-to-end tests (`apps/e2e`). |
| 5.8 Your Mac | The desktop app serves shell and files with **your approval for every command** (Ask every time / Always allow / Never allow); files move between your Mac and the cloud computer. |
| 5.9 Computers UI | The Computers page: state, start, stop, reset, your desktops and their policy; terminal output in tool cards. |
| 5.10 Eval harness + OSWorld | `apps/evals` *(new)*: the benchmark harness ([evals.md](docs/evals.md#3-the-harness)), and its first benchmark, OSWorld 2.1 (Docker or AWS; a Mac has no KVM). First runs; the verified submission once it's competitive. |

**Decisions**
- **One cloud computer per user, shared by their agents** (Grok Bot). The VM is the wall between users; your agents share its files and browser sign-ins, each in its own browser. Separate agents are not a security boundary.
- **Two swap points.** `MachineProvider` boots machines (Docker, E2B, Daytona, our own Firecracker later): about five methods. The **computer protocol** is what the server speaks to any computer: anything that dials in and speaks it works, whatever it runs on. The tools only ever talk to the hub.
- **A computer says what it can do** (`shell`, `files`, `browser`) in its hello, and the tools offer only that. Your Mac has no `browser` in Phase 5.
- **No sandbox inside the cloud computer.** The VM is the sandbox; the agent can do anything in it. What leaves it is Sentinel's job (Phase 7), like Muse's.
- **Your Mac is opt-in, per command.** Default Ask every time, the exact command shown; a card in the desktop app answers it. Never allow turns it off.
- **Nothing secret on a computer's disk, nothing secret the agent can read.** Model keys, memory, connector tokens and vault logins stay on the server. Browser cookies live encrypted in the database and, on the computer, only in the program's memory; the agent's commands run as another Linux user, with a clean environment. Passwords are typed by you in a takeover (Phase 7 adds the filler).
- **The computer dials out.** Laptops and VMs sit behind NAT; the server doesn't. In development a cloud VM can't reach `localhost`, so Docker comes first.

**What you'll learn:** WebSockets, RPC over messages, reconnect with backoff, spawning processes and streaming output, VMs and microVMs, Playwright and Chrome DevTools, computer use, token auth.

**Done when:** an agent builds and runs a small project on your cloud computer with the output streaming live, browses a site in its own tab while you watch, hands you a login step and carries on, runs an approved command on your Mac, and nobody else's agents can reach your computers.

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
| 6.5 Shared memory | hand-offs between agents through the shared documents from Phase 4 (`PROJECTS.md`, notes a coordinator leaves for a specialist). Phase 11 adds the shared world graph; each agent's own lessons stay private ([memory architecture §7](docs/memory-architecture.md#7-multi-agent-memory)). |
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
| 7.6 Sign-in | The browser is 5.6's. A `Filler` in the computer program, which the agent's user can't reach. Sign-in flow: the filler makes a one-time key → approval card → your device finds the login, seals it to that key → the filler checks the **current page** really is that site (browser-use), types username, password and 2FA code, wipes them. The model sees `{ filled: true }`. Passkeys, CAPTCHAs, push-2FA → "Take over" (ChatGPT agent). |
| 7.7 Audit log | Who asked, what, which device answered. Never values. |
| 7.8 AgentDojo | AgentDojo in `apps/evals`, run before and after Sentinel: utility, utility under attack, attack success. Results sent to its leaderboard by pull request. |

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
| 8.2 Scheduler | wakes due routines → a queued run for the agent. In-process like the Runner until Phase 9. |
| 8.3 Webhooks | a secret URL per routine → a queued run. |
| 8.4 Routines UI | editor with a readable schedule ("every weekday at 9:00"). |

**Decisions:** routines are just queued runs (same runner, tools and Sentinel). After downtime, a missed run runs once, not ten times.

**What you'll learn:** cron, time zones, catch-up policies, webhook security.

**Done when:** a daily routine runs reliably, survives restarts without double-running, and a webhook triggers an agent.

---

## Phase 9 — Hosting

**Goal:** the control plane runs in the cloud for many users, so everything works with your laptop closed. (Cloud *computers* come from Phase 5.)

| Substep | What gets coded |
|---|---|
| 9.1 Deploy the server | Dockerfile, HTTPS, secrets from env, backups. |
| 9.2 Postgres | Done in 3.7: set `DATABASE_URL`. |
| 9.3 Workers | runners in separate processes: runs claimed with a lease, dead runners' runs requeued (Aegra / LangGraph workers); Redis for the live push. |
| 9.4 More providers | another cloud provider, or our own Firecracker machines, behind the same `MachineProvider`. |
| 9.5 Limits | per-user quotas and rate limits. |

**What you'll learn:** deployment, TLS, running Postgres, queues and leases, backups, running a service for many users.

**Done when:** you can close your laptop and agents keep working, for every user on the server.

---

## Phase 10 — Everywhere

Polish and reach. Independent pieces, in any order; each becomes its own substep.

| Piece | What it is | What you'll learn |
|---|---|---|
| **Mobile app** | Expo app sharing logic with `packages/client`; push notifications for approval cards. | React Native, push notifications. |
| **Connectors (MCP)** | Gmail, GitHub, Calendar… with credentials in the user's vault. | Model Context Protocol, third-party OAuth. |
| **Passkeys** | Sign in without passwords. | WebAuthn. |
| **Traces** | Every model call, token count and cost (Langfuse). | LLM observability. |
| **Desktop release** | Signed, auto-updating builds for Mac / Windows / Linux. | Code signing, auto-update. |

---

## Phase 11 — Advanced memory

**Goal:** the rest of the [memory architecture](docs/memory-architecture.md), on the contract Phase 4 built: agents that remember everything you've told them, know what changed and when, learn from what worked and what didn't, and **proof that it works: every part is measured on BEAM as it lands.** This phase is what the biggest announcements are about.

**You'll see:** say "I moved to Berlin" and it knows where you live now *and* where you lived before. Ask "what happened with the job search?" and get the story across a dozen chats. The Memory page shows why it believes anything (the conversation it came from) and deleting a chat removes everything learned from it. And a scoreboard: BEAM after every part.

| Substep | What gets coded | BEAM check |
|---|---|---|
| 11.0 Skeleton | The new parts, `MemoryWorker`, and O's side of `Journal` and `MemoryModel` (both declared in Phase 4). Phase doc ([phase-11-advanced-memory.md](docs/phase-11-advanced-memory.md)). | — |
| 11.1 BEAM in the harness | The BEAM adapter in `apps/evals` (from 5.8): its official scorer at a pinned commit, the pinned judge. `importConversation`: BEAM's conversations become ordinary chats with their real timestamps, so the test goes through the same code you do. The **BEAM slice** (below). | first rows: none, long context, documents only (Phase 4) |
| 11.2 Conversation recall | **The journal is the `event` table**, no new copy. `event_search`: a full-text index (Postgres `tsvector`) over message text, kept in step by the database. The conversation part; `assemble` now fuses parts by rank. What's found goes next to your message for that turn only. `memory_search`, a tool to dig deeper. | **conversation only**: the line every later part must beat |
| 11.3 Memory worker | `MemoryWorker`: after every run, each part absorbs the events after its cursor (`memory_cursor`, one per user and part). A restart resumes from the cursor; a part switched on later back-fills from 0. `PiMemoryModel` for memory's LLM calls. Core documents now learn by themselves: extract → classify → resolve against what's known → update; corrections replace old facts, and the old version is kept. | knowledge update, contradiction resolution |
| 11.4 Episodes | `episode` + its search index: what happened across chats, as summaries (goal, actions, outcome, lessons), linked to the events behind them. | multi-session reasoning, event ordering, summarization |
| 11.5 Temporal graph | Graphiti's REST server + Neo4j (Docker Compose for development). The graph part: episodes in; facts out with `valid_at` / `invalid_at`; recall "as of" a date. Only our server talks to Graphiti, and it always sets the user's scope itself. | temporal reasoning, knowledge update, information extraction |
| 11.6 Dreaming | The worker's second job, on a timer: each part's `consolidate` merges repeated observations, flags stale or contradicting facts, tightens the core documents. Every change is a version with its evidence. | abstention, contradiction resolution; overall must not drop |
| 11.7 Lessons & skills | Lessons from successful *and* failed runs (ReasoningBank: judge the run → distil a lesson → store it); a `SKILL.md` library (yours, and per agent) with `skill_list` / `skill_read`; a lesson that keeps proving useful becomes a skill. Skills editor. | regression check only: LongMemEval-V2 and our own benchmark test this |
| 11.8 Memory UI, deeper | Facts / preferences / inferences / goals across all parts; "why?" shows the evidence; deleting a chat makes every part forget what came from it. | — |
| 11.9 Other memories | mem0 and past.dev as parts, behind the same `MemoryPart` interface. Same slice, same model, same judge. | the controlled comparison |
| 11.10 Full BEAM | The full 1M and 10M splits, 3 trials, every configuration: none · conversation only · documents only · full · mem0 · past.dev. Results and manifests published. Then LongMemEval-V2. | **the headline number** |

**The BEAM slice.** A fixed subset, chosen once and committed (`apps/evals/benchmarks/beam/slice.json`): 4 conversations at 128K and 2 at 1M, with all their questions (~120), covering all 10 BEAM abilities. One trial, the same judge as the full runs. Every checkpoint adds a row to the scoreboard in the phase doc: the overall score, the score per ability, cost and latency.

**The rule for every part:** it's switched on by default only if the slice's overall score doesn't drop and the abilities it targets go up. If it doesn't, it gets fixed before the next part starts. Slice numbers are internal progress; only 11.10's full run is ever called a BEAM score.

**Decisions**
- **The journal is the `event` table.** It already keeps every message with its owner, chat, run and time, in order. Messages from outside chats (connectors, webhooks) widen it with a `source` column, not a second table.
- **Background work is a cursor over event ids,** in the server's process like the Runner, or in workers since Phase 9: restart-safe, back-fill for free, nothing extra to deploy.
- **Recall uses no LLM.** Search, documents and graph lookups are fast enough for every turn; deeper digging is a tool the agent chooses.
- **No separate vector database.** Graphiti embeds what it needs inside the graph; everything else uses full-text search. Embeddings on the event table only if the BEAM slice shows keyword search missing things.
- **Measured while building.** A part that doesn't move the slice isn't done.

**Launched as a Memory Launch Week** ([posts](docs/posts.md)): sneak peeks (P3) while the phase is built, slice results kept internal, then five launches in five days when 11.10 lands (P4–P8), ending with the BEAM-10M result and the open-source memory repo.

**What you'll learn:** episodic, semantic and procedural memory, temporal knowledge graphs, LLM extraction pipelines, background workers with cursors, retrieval and rank fusion, how benchmarks and LLM judges work, ablation studies.

**Done when:** your agents recall anything from any chat, corrections stick while history is kept, you can see why it knows something and delete it everywhere, a lesson becomes a skill, every part has its slice result, and the full BEAM run is published with the ablation and the mem0 / past.dev comparison.

---

## Phase 12 — Proactivity

**Goal:** agents react when something in your world changes, and now and then offer a useful idea nobody asked for. Built on Phase 11's memory, Phase 8's routines and Phase 10's connectors.

| Substep | What gets coded |
|---|---|
| 12.1 Standing intents | "Tell me when a company I applied to makes an offer" becomes a structured intent (event, conditions, entities, allowed action, cooldown, expiry), validated and stored. A fact changing in memory → event router → intent matcher → a queued run. Deterministic matching first, a small LLM check only for what's left ([memory architecture §5](docs/memory-architecture.md#5-event-driven-memory-and-standing-intents)). |
| 12.2 Opportunity engine | Event-driven and periodic reviews of goals and recent work → candidate suggestions, weighed for relevance, novelty, evidence and interruption cost → delivered at a good moment; accept / dismiss feedback is learned. Never authorises anything by itself ([§6](docs/memory-architecture.md#6-proactive-intelligence-the-opportunity-engine)). |
| 12.3 Inbox UI | Suggestions and fired intents in one place: accept, dismiss, snooze. |
| 12.4 π-Bench & Pare-Bench | Both in `apps/evals`: proactivity and completeness; success with a low proposal rate. |

**Decisions:** intents and accepted suggestions are just queued runs (same runner, tools and Sentinel). The agent only wakes when a condition really holds.

**What you'll learn:** event-driven design, matching conditions cheaply, when an assistant should speak up and when it shouldn't.

**Done when:** an intent fires exactly when its condition becomes true, never twice, and suggestions get accepted more often than dismissed.

