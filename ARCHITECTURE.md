# Architecture

> AI agent platform where every user has their own team of agents. "O" is a code name — the product name lives in `packages/brand`.
> Inspired by xAI's Grok Bot (persistent named agents, each with its own soul, memory and computer, talking to each other) and Meta Muse (isolated computer, guard agent, credential vault).

## The idea in one line

**Clients** are where you talk. The **server** is the control plane: one server for everyone, home of every user's agents. **Computers** are where agents work.

```
 CLIENTS            SERVER — the control plane (one for everyone)                 COMPUTERS
 web/desktop/  ─▶  ┌───────────────────────────────────────────────────────────┐
 mobile            │  SHARED      auth · tool catalog · provider catalog       │
                   │                                                           │
                   │  USER "Abhinav"                       USER "Sam"   …      │
                   │  ├ LLM keys + subscriptions (vault)   ├ (same, own)       │
                   │  ├ settings, skills library           │                   │
                   │  │                                    │                   │
                   │  ├ AGENT "Researcher"   AGENT "Coder" ├ AGENT "Writer" …  │
                   │  │ ├ definition: name, description,  │                   │
                   │  │ │  instructions, model, tools     │                   │
                   │  │ ├ memory (documents it keeps)     │                   │
                   │  │ ├ skills, routines, inbox         │                   │
                   │  │ └ sessions → runs (status here)   │                   │
                   │  │                                    │                   │
                   │  ├ COMPUTERS: any of this user's      │                   │
                   │  │  agents can use any of them ─┐     │                   │
                   │  └ MESSAGING between this user's agents · SENTINEL        │
                   └─────────────────────────────────┼─────────────────────────┘
                                          ┌──────────┴──────────┐
                                          ▼                     ▼
                                   cloud computer          your Mac
                                   (one per user)       (desktop app, you approve)
```

- **Clients**: desktop (Electron) first, the same UI on the web, mobile (Expo) later. The UI is one package (`packages/client`); each client is a thin shell around it. All use the same HTTP API with bearer tokens.
- **Server (control plane)**: one Node process that serves **every user**. Anyone can create an account. It runs anywhere: your Mac in development, a cloud VM in production.
- **Users**: each account has its own provider keys, settings and **its own agents**. One user might have 5 agents, another 10. Users never see each other's data.
- **Computers**: each user has **one cloud computer** (a VM that keeps working with your laptop closed) and, if they allow it, their **desktops** (through the desktop app). A computer belongs to a user, not an agent: any of that user's agents can use any of their computers. To the server they're all the same: something that dials in and speaks the **computer protocol**.

### Multi-user rules
- **Every row has an owner.** Tables carry `userId`, and every query filters by it. Core functions take `userId` as their first argument.
- **Agents talk only within their user.** Your Researcher can message your Coder, never someone else's agent.
- **Keys are per user.** pi gets a credential store scoped to one user, so a model call can only ever use that user's keys.
- **Not found = not yours.** Asking for something that belongs to another user answers 404, so IDs reveal nothing.

---

## Building blocks

### 1. Agent
An agent is a **definition**, stored in the server's database: the same shape as an agent in the OpenAI Agents SDK, Claude Managed Agents, Mastra or Google ADK. It lives on the server, never on a client or on its computer, so it can switch computers without losing who it is.

| Part | What it is | Who writes it |
|---|---|---|
| `name` | e.g. "Researcher". Unique per user; agents message each other by name. | you |
| `description` | One line on what it's for. Shown on its card; other agents read it to decide whom to ask. | you |
| `instructions` | Its system prompt in Markdown: who it is, how it works, its rules. | you |
| `model` | Provider + model it thinks with. (+ thinking level, Phase 3) | you |
| Memory | Documents it keeps for itself between conversations (`user.md`, `projects.md`…). Starts empty. Phase 4 makes these versioned core documents (shared `USER.md`… plus the agent's own), written with a memory tool; Phase 11 grows them into the full [memory architecture](docs/memory-architecture.md). | the agent (Phase 4), and you |
| Skills | Reusable know-how (`SKILL.md` with frontmatter). Its own, plus your shared library. | you (Phase 11) |
| Tools | What it can do: memory, computer, messaging… | you pick (Phase 4+) |
| Routines | When it wakes by itself (schedule, webhook). | you (Phase 8) |

**No status on the agent.** Like every framework we looked at, status lives on **runs**: a *session* is a conversation with an agent; a *run* is one turn in it (`queued → running → completed / failed / cancelled`, later `waiting_for_approval`). "Is this agent busy?" means "does it have a running run?" (Phase 3).

**Instructions vs memory.** You own the instructions; the agent owns its memory. They're kept apart, as in Anthropic's memory tool, Managed Agents memory stores, Letta's memory blocks and Deep Agents' `/memories/`.

### 2. Computer
Where agents do their work: shell, files, and a browser. Modelled on Grok Bot and Meta Muse ([Phase 5](docs/phase-5-computers.md)).

- **Owned by the user.** One cloud computer per user, shared by all their agents (each agent gets its own browser; they share one cookie jar, so a sign-in counts for all), plus their desktops. Nobody else's agents can reach them.
- Every computer runs the same **computer program** (`packages/computer`): on the cloud computer it's `apps/computer`, on your Mac it runs inside the desktop app.
- It **dials out** to the server over WebSocket (works behind NAT / firewalls), says what it can do (`shell`, `files`, `browser`), and answers requests.
- **The cloud computer is the sandbox**: a VM with a persistent disk, stopped when idle and started on the next tool call. A **machine provider** boots it.
- **Your Mac is opt-in, per command**: the desktop app asks you before each one (Ask every time / Always allow / Never allow).
- Never sees model keys, memory or connector tokens. The browser's cookies are kept encrypted on the server; on the computer they're only in the program's memory. The program runs as root, the agent's commands and files as `agent`, so agents use sign-ins but never see them.

### 3. Messaging between agents
Agents of the **same user** can talk to each other; agents of different users can't.

- **Direct message** — `send_message(to, text)` drops a message in the target's inbox tagged with the sender; the reply comes back the same way.
- **Group chat** — you + several agents. An agent replies when @mentioned or when it's the coordinator. A hop limit prevents loops.
- **Shared files** — hand-offs via files shared between a user's agents (stored in the database, like agent files).
- **Coordinator pattern** — a "Chief of Staff" agent splits work and messages specialists.

### 4. Routines
A schedule, webhook or event simply drops a message in the agent's inbox. Same runner, same tools, same rules. No separate automation system.

### 5. Sentinel (safety)
A check that runs before risky actions (deleting, sending anything outward, spending, unknown commands). Outcome: **allow**, **deny**, or **ask you**. When it asks, the turn pauses and resumes once you answer.

### 6. Vault
Each user's LLM keys and subscription tokens (and later website logins) are encrypted at rest on the server and injected only at the moment of use. The model never sees raw secrets.

### Two swap points
| Interface | Now | Later |
|---|---|---|
| `AgentRuntime` | pi (`pi-agent-core` + `pi-ai`) | Mastra or anything else |
| `MachineProvider` (boots machines) | Docker | Daytona, our own Firecracker… |
| The computer protocol (talks to computers) | the cloud computer program, the desktop app | anything that dials in and speaks it |

---

## Message flow

1. Client `POST`s a message with a `nonce` (retries never double-run). Server saves it, replies "accepted" immediately.
2. Message enters the agent's **inbox**.
3. **Runner** picks it up, builds the context: the agent's instructions + its memory (the list of documents) + skills index + session history.
4. **Runtime** (pi) calls the model. Text and thinking stream out as events.
5. Tool call → **Sentinel** check → **computer hub** → WebSocket → the **computer program** on one of your computers. Output streams back live.
6. Repeat until done. The run ends as `completed`, `cancelled` or `failed`. The agent may update its memory along the way.
7. Every step is **saved first, then streamed** over SSE to all open clients. Reconnects resume with `Last-Event-ID`.
8. **Stop** / **steer** / **approve** go to the same runner mid-turn. What you write while the agent works waits in the chat's queue until the agent reads it.
9. A restart or a busy model doesn't end the work: the run goes on by itself ([3.7](docs/phase-3-chat.md#37--keeps-going)).

```
api/chats/$id/messages ─▶ core/agents/inbox ─▶ core/agents/runner ─▶ runtime/pi
        ─▶ tools/* ─▶ sentinel ─▶ computers/hub ─▶ (WS) ─▶ computer program handlers
every step ─▶ core/bus ─▶ api/chats/$id/events (SSE) ─▶ useEventStream ─▶ Chat UI
```

### Wires
| Link | Transport | Carries |
|---|---|---|
| Client ↔ Server | `POST` + one `SSE` stream | Commands: send, stop, steer, approve. Events (AG-UI shaped): text, thinking, tool start/output/end, status, approvals |
| Server ↔ Computer | One WebSocket opened by the computer | The computer protocol: hello, request, chunk, reply, cancel; shell, files, browser |

---

## Security
- Accounts: email + password (hashed with scrypt), sessions as bearer tokens.
- Isolation between users: see [Multi-user rules](#multi-user-rules).
- LLM keys stay on the server, encrypted (AES-GCM envelope).
- A cloud computer gets its own token when it's made (the server keeps only its hash); a desktop connects with your signed-in session.
- The cloud computer is a VM, one per user. Your Mac runs nothing without your approval.
- Sentinel gates risky actions.
- Origin checks; server binds to localhost unless deliberately exposed.

---

## Stack

| Part | Pick |
|---|---|
| Language / runtime | TypeScript 7, Node 26 |
| Repo / tooling | pnpm + Turborepo, Vite 8, Vitest 5, Biome 2, tsdown, Playwright |
| Server | Hono on Node (plain HTTP API, later SSE + WebSocket) |
| Client UI | React 19.3, TanStack Router (hash history) + TanStack Query |
| UI components | **Opaline only** (`packages/ui`, grown from Spar's UI). Nothing outside it. |
| Desktop | Electron (Vite renderer, tsdown main/preload, sandboxed preload, `app://` protocol, token in OS keychain via `safeStorage`) |
| Auth | Better Auth (email + password, open sign-up, bearer tokens for every client; passkeys later) |
| Agent | `@earendil-works/pi-agent-core` + `@earendil-works/pi-ai` |
| Database | Postgres + Drizzle: inside the server (PGlite) by default, a Postgres server with `DATABASE_URL` |
| Work due later | pg-boss, in the same Postgres |
| Schemas | TypeBox (tools / events), Zod 4 (forms) |
| Live updates | SSE to clients, WebSocket to computers |
| Computers | Docker / OrbStack locally → Daytona / E2B |
| Later | Expo (mobile), Langfuse (traces) |

Runs on macOS, Windows and Linux (the server and the computer program are plain Node).

---

## Repository layout

```
/
├─ package.json            workspace scripts: dev, build, test, lint
├─ pnpm-workspace.yaml     apps/* and packages/*
├─ turbo.json              build/test/dev pipeline
├─ biome.json              lint + format rules
├─ tsconfig.base.json      shared TS settings
├─ .env.example            DATA_DIR, SECRET_KEY, PORT, DAYTONA_API_KEY…
│
├─ apps/
│  ├─ server/              Hono HTTP API (thin; logic lives in packages/core)
│  ├─ desktop/             Electron shell around packages/client
│  ├─ web/                 browser shell around packages/client
│  └─ computer/            the computer program's entry on a cloud computer
│
└─ packages/
   ├─ client/              the whole client UI (built only from Opaline UI)
   ├─ ui/                  Opaline: components, the chat thread, the composer
   ├─ brand/               product name, CLI name, data folder name
   ├─ protocol/            every message shape that crosses a wire
   ├─ db/                  database schema + client
   ├─ core/                THE BRAIN: agents, inbox, runner, messaging, sentinel, vault…
   ├─ runtime/             AgentRuntime interface + pi adapter (swap point)
   ├─ tools/               tools agents can use
   ├─ computer/            the computer program: connection, handlers (shell, files, browser)
   └─ machines/            boot machines: docker, then a cloud provider (swap point)
```

### `packages/brand`
```
src/index.ts        export const brand = { name, slug, cliName, dataDirName, dockerImage }
```

### `packages/protocol` — shared types (TypeBox)
```
src/ids.ts          branded IDs: UserId, AgentId, ChatId, ComputerId, EventId
src/messages.ts     AG-UI messages (@ag-ui/core): user, reasoning, assistant, later tool
src/events.ts       events sent to clients: AG-UI streaming events (TEXT_MESSAGE_*,
                    REASONING_MESSAGE_*, later TOOL_CALL_*), plus saved run and message events
src/commands.ts     client → server: sendMessage{chatId,text,nonce}, stop, steer, approve/deny
src/computer.ts     the computer protocol: hello, welcome, request, chunk, reply, cancel;
                    ComputerMethods (shell.run, files.*, browser.*)
src/agent.ts        Agent definition shape; RunStatus (queued|running|completed|failed|cancelled)
src/index.ts        re-exports
```

### `packages/db` — Drizzle + Postgres
```
src/schema/auth.ts          Better Auth tables (users, sessions, accounts, passkeys)
src/schema/providers.ts     provider_credentials: userId, provider, encrypted blob, kind (apiKey|oauth)
src/schema/agents.ts        agent: id, userId, name, description, instructions, provider, model
                            memory: agentId, name, content   (the agent's memory documents)
src/schema/computers.ts     computer: id, userId, kind (cloud|desktop), name, machine, token hash, policy (5.1)
src/schema/sessions.ts      session: a conversation with an agent (later: group chats with members)
src/schema/runs.ts          run: one turn; status queued|running|completed|failed|cancelled; agent version
src/schema/events.ts        events: id (sequence), sessionId, runId, type, payload JSON, createdAt  ← source of truth
src/schema/inbox.ts         inbox_items: agentId, from (user|agent|routine), chatId, text, nonce, state
src/schema/routines.ts      routines: agentId, trigger (cron|webhook|event), prompt, nextRunAt
src/schema/approvals.ts     approvals: agentId, action JSON, state (pending|allowed|denied), decidedAt
src/client.ts               openDb: a Postgres server (DATABASE_URL), or PGlite in DATA_DIR/postgres; runs migrations
src/lock.ts                 one server at a time picks up work (holdLock), one per data folder (claimFolder)
src/storable.ts             text and JSON Postgres can keep
drizzle/                    generated migration SQL
```

### `packages/runtime` — swap point #1
```
src/types.ts        interface AgentRuntime { run(input, ctx): AsyncIterable<RuntimeEvent>; steer(); abort() }
                    RuntimeEvent = our own neutral event type (not pi's)
src/pi/index.ts     PiRuntime: builds a pi Agent (model, system prompt, tools, history) and runs it
src/pi/events.ts    maps pi events (message_update, tool_execution_*, turn_end) → RuntimeEvent
src/pi/models.ts    pi-ai setup: providers, getModel, getApiKey hook (pulls from the vault)
src/pi/tools.ts     converts our tool definitions → pi AgentTool
```

### `packages/tools` — what agents can do
```
src/types.ts                ToolDef { name, description, params (TypeBox), risk, run(args, ctx) }
                            ctx = { agent, computer, sendEvent, signal }
src/computer/shell.ts       shell: runs a command on the agent's computer, streams output (built in core/tools/shell-tool.ts, 5.5)
src/computer/files.ts       read_file, write_file, edit_file, list_dir (built in core/tools/file-tools.ts, 5.5)
src/computer/browser.ts     browser: the agent's own browser and tabs, sign-ins shared, each action ends with a screenshot (built in core/tools/browser-tool.ts, 5.6)
src/agent/memory.ts         memory: view / create / str_replace / insert / delete / rename on the agent's memory store
src/agent/skills.ts         skill_list / skill_read / skill_write
src/agent/messaging.ts      send_message(to, text), list_agents, post_to_group(chatId, text)
src/index.ts                registry: default tool set per agent
```

### `packages/machines` — swap point #2
```
src/provider.ts     interface MachineProvider { create, start, stop, destroy, info }
                    (boots the machine; the computer program inside dials back to the server)
src/docker.ts       containers on this computer (development, self-hosting)
src/index.ts        exports; the cloud provider (Daytona) joins in 5.4
```

### `packages/computer` — the computer program
```
src/serve.ts        serveComputer: connect, answer requests (approve first, on your Mac)
src/connection.ts   the WebSocket to the server: hello, reconnect with backoff
src/handler.ts      Handler, HandlerError
src/handlers/       shell.ts, files.ts, browser.ts (one Chromium, a browser context per agent, Playwright);
                    index.ts picks them (computerHandlers)
src/cookie-jar.ts   what changed in a browser's cookies, to share it with the other agents' browsers
src/server-cookies.ts the cookie jar's home on the server: loaded from welcome, saved with cookies { … }
src/run-as.ts       the agent's own Linux user: its commands and files run as `agent`, not root
```

### `packages/core` — the brain
```
src/index.ts                createCore(): wires everything; the public API used by apps/server
src/bus.ts                  event bus: save event to DB → fan out to SSE listeners (per chat / per user)

src/agents/service.ts       AgentService: create / list / get / update / remove a user's agents
src/memory/memory-service.ts MemoryService: the Memory page's view of every memory document (shared and each
                            agent's own): edit, history, restore, redact; checks a private one is your agent's
src/agents/prompt.ts        builds the context: instructions + memory + skills index + computer info
src/agents/inbox.ts         per-agent queue: enqueue (dedupe by nonce), process one at a time
src/agents/runner.ts        turn loop: take inbox item → load history → runtime.run →
                            stream events to bus → save → set the run's status → next item

src/messaging/direct.ts     agent → agent DM: deliver to target inbox, tag sender
src/messaging/groups.ts     group chats: members, who responds (@mention / coordinator), hop limit

src/computers/hub.ts        the computers online now: request/response by id, streamed chunks, cancel
src/computers/service.ts    a user's computers: the cloud one made on first use; desktops and their policy
src/computers/cloud-machines.ts  the cloud computer's machine: booted on demand, stopped when idle

src/sentinel/policy.ts      rules: allow / deny / needs you (by tool risk + args)
src/sentinel/approvals.ts   pause the turn, emit approval.requested, resume on answer

src/vault/cipher.ts         Cipher: AES-256-GCM encryption with SECRET_KEY
src/vault/credential-store.ts  UserCredentialStore: pi's CredentialStore on the DB, one per user, locked per provider

src/models/catalog.ts       the provider list (from pi), popular ones first
src/models/live-catalog.ts  LiveCatalog: every provider's current models (pi.dev) and release dates (models.dev)
src/models/service.ts       ModelsService: per-user pi Models, save/remove keys, available models
src/models/logins.ts        LoginService: subscription sign-in (OAuth) as pollable state
src/settings/service.ts     SettingsService: per-user settings (default model)
src/device-id.ts            stable install ID (ChatGPT sign-in)
src/errors.ts               InvalidRequestError (→ 400), NotFoundError (→ 404)

src/routines/scheduler.ts   wakes due routines → message into the agent's inbox
src/routines/webhooks.ts    webhook trigger → inbox

```

### `apps/server` — Hono HTTP API
Thin: it checks who you are and what you sent, then calls core.
```
src/index.ts               starts listening (127.0.0.1:3000 by default)
src/config.ts              settings from .env with defaults; secrets generated once into <data>/secrets.json
src/core.ts                the one createCore() instance
src/auth.ts                Better Auth: email + password, open sign-up, bearer tokens
src/app.ts                 assembles the API, in order: CORS → public → requireUser → user routes

src/http/types.ts          AppEnv: what routes can read from the request (userId)
src/http/require-user.ts   middleware: bearer token → session → c.set("userId")
src/http/validate.ts       jsonBody(schema): Zod-check the body, 400 with the first problem
src/http/errors.ts         thrown errors → JSON (400 / 404 / 409 / 500)

src/routes/agents.ts       GET/POST /api/agents · GET/PATCH/DELETE /api/agents/:id
src/routes/memory.ts       GET /api/agents/:id/memory · GET/PUT/DELETE /api/agents/:id/memory/:name
src/routes/providers.ts    GET /api/providers · PUT/DELETE /api/providers/:id/key
src/computer-socket.ts     /api/computers/connect: computers dial in (WebSocket): token, hello, hub
src/routes/models.ts       GET /api/models
src/routes/settings.ts     GET /api/settings · PUT /api/settings/default-model
src/routes/logins.ts       POST /api/logins · GET /api/logins/:id · POST …/answer · DELETE
                           later: agents, chats + events (SSE), runs, approvals, computers (WebSocket)
test/                      real routes + real auth + Postgres in memory; proves users are isolated
```

### `packages/client` — the client UI (Opaline UI only)
```
src/App.tsx               <ClientApp config>: providers, sign-in gate, hash router
src/config.tsx            ClientConfig { serverUrl, tokens, shell }; TokenStore; localStorage store for web
src/lib/client.ts         ApiClient: Better Auth (bearer) + one method per API route
src/lib/types.ts          shapes the server returns (until packages/protocol exists)
src/lib/provider-icon.ts  pi provider id → Opaline ProviderIcon
src/screens/Login.tsx     sign in, or create an account
src/screens/Layout.tsx    top bar (window drag region, macOS traffic-light inset), nav, sign out
src/lib/model-groups.tsx  models grouped by provider for ModelPicker (shared)
src/screens/home/         HomePage (agent cards), AgentCard, NewAgentDialog, useAgents
src/screens/agent/        AgentPage → ProfileCard, InstructionsCard, DeleteAgentCard
src/screens/memory/       MemoryPage → DocumentList, DocumentPanel (DocumentEditor | HistoryList), use-memory
src/screens/providers/    ProvidersPage → DefaultModelCard, SubscriptionsCard (+ SignInDialog),
                          ApiKeysCard (+ ApiKeyDialog), use-providers
later: chat (Opaline AgentThread), computers, settings
src/styles.css            Tailwind + Opaline styles
```

### `apps/desktop` — Electron
```
src/main.ts          window, app lifecycle, answers preload's IPC messages
src/app-protocol.ts  serves the packaged UI at app://desktop (refuses paths outside it)
src/session-token.ts login token on disk, encrypted with the OS keychain (safeStorage)
src/preload.ts       sandboxed bridge: window.desktop = { serverUrl, platform, tokens }
src/renderer/        index.html + main.tsx → <ClientApp shell="desktop">
scripts/dev.mjs      Vite (renderer HMR) + tsdown (main/preload) + Electron
```

### `apps/web` — browser
```
index.html + src/main.tsx   <ClientApp shell="web">, token in localStorage
vite.config.ts              dev proxy /api → server
```

### `apps/computer` — on a cloud computer
```
src/main.ts         reads O_SERVER_URL and O_COMPUTER_TOKEN, runs serveComputer
image/Dockerfile    our computer image: Node, git, a user "agent", the bundled program
tsdown.config.ts    bundles the program into dist/main.mjs
```

---

## Runtime data

Server data folder (`~/.<brand>/` or a server volume):
```
postgres/       the database: users, sessions, keys, agents, agent files, chats, events, jobs…
                (not there with DATABASE_URL: then it's on that server)
postgres.pid    which server has the folder open; a second one refuses to start
secrets.json    generated SECRET_KEY + auth secret (back it up with the database)
device-id       stable install ID (ChatGPT sign-in)
```
**All user data is in the database.** An agent's definition is a row in `agent`, its memory documents are rows in `memory`; skills and shared memory will be too. So:
- backing up the server means backing up the database + `secrets.json`;
- creating an agent and its files is one database transaction;
- nothing is ever read from a path built from user input;
- with `DATABASE_URL`, the server needs no disk of its own. A new one takes over from the old without losing a run; running several side by side comes with workers (9.3).

On the cloud computer, a persistent disk:
```
/workspace      your agents' files, shared by all of them
home            shell config, the agent's own settings
```
Browser sign-ins aren't on it: the cookie jar is in the server's database (`browser_cookies`, encrypted), and on the computer only in memory.

---

## Build order

See [ROADMAP.md](ROADMAP.md): ten phases, from Phase 1 Foundation (done) to mobile. Each phase is a series of small commits, and each phase has a `docs/phase-N-*.md` explaining how it works.

---

## References
- [xAI: Designing Grok Bot](https://x.ai/news/designing-grok-bot) · [Grok Bot docs](https://docs.x.ai/grok-bot/bots) · [Grok Bot internals (gist)](https://gist.github.com/wtfsayo/b80f74f4f64d18ced8c84502a23148fe)
- [Meta Muse review](https://www.eesel.ai/blog/meta-muse-agent-review)
- [pi-mono](https://github.com/badlogic/pi-mono)
