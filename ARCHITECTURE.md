# Architecture

> Personal AI agent platform. "O" is a code name — the product name lives in `packages/brand`.
> Inspired by xAI's Grok Bot (persistent named agents, each with its own soul, memory and computer, talking to each other) and Meta Muse (isolated computer, guard agent, credential vault).

## The idea in one line

**Clients** are where you talk. The **server** is the brain and the home of every agent. **Computers** are where agents work.

```
 CLIENTS            SERVER (brain + home for all agents)                         COMPUTERS
 web/desktop/  ─▶  ┌──────────────────────────────────────────────────────┐
 mobile            │  ACCOUNT (shared)  auth · LLM keys · vault · tools ·   │
                   │                    connectors · skills library         │
                   │                                                         │
                   │  AGENT "Researcher"        AGENT "Coder"      ...       │
                   │  ├ SOUL.md  (who)          ├ SOUL.md                    │
                   │  ├ USER.md  (about you)    ├ USER.md                    │
                   │  ├ MEMORY.md (learned)     ├ MEMORY.md                  │
                   │  ├ skills/  (its own)      ├ skills/                    │
                   │  ├ routines (schedules)    ├ routines                   │
                   │  ├ chats + inbox (queue)   ├ chats + inbox              │
                   │  └ computer ──────────┐    └ computer ───────┐          │
                   │                       │                      │          │
                   │  MESSAGING  DMs · group chats · shared files  │          │
                   │  SENTINEL   approves risky / outbound actions │          │
                   └───────────────────────┼──────────────────────┼──────────┘
                                           ▼                      ▼
                                     Daytona box             your Mac
```

- **Clients**: desktop (Electron) first, the same UI on the web, mobile (Expo) later. The UI is one package (`packages/client`); each client is a thin shell around it. All use the same HTTP API with bearer tokens.
- **Server**: one Node process. Runs anywhere — your Mac or a cloud VM.
- **Computers**: your Mac / Windows / Linux machine, a Docker container, or a Daytona / E2B sandbox. All are the same thing to the server: a machine running the **computer daemon**.

---

## Building blocks

### 1. Agent
An agent's identity lives on the **server** in its own folder, so it can move to a different computer without losing who it is.

| Part | What it is |
|---|---|
| `SOUL.md` | Name, job, personality, how it works. Written at creation; the agent can refine it (with approval). |
| `USER.md` | What it knows about you. Size-limited. |
| `MEMORY.md` | What it has learned. Size-limited; the agent curates it. |
| `skills/` | Its own skills (`SKILL.md` with frontmatter). Can also use the shared library. |
| Routines | When it wakes by itself (schedule, webhook, event). |
| Inbox | One queue per agent. User messages, agent messages and routine wakes all land here and run one at a time. |
| Status | `idle · thinking · working · waiting · blocked · done`, streamed live. |
| Computer | The machine it works on. Own computer by default; sharing is allowed. |

### 2. Computer
Where the agent does its work: files, shell, later browser / terminal / MCP.

- Every computer runs the same small **computer daemon**.
- The daemon **dials out** to the server over WebSocket (works behind NAT / firewalls) and reports OS, shell and workspace.
- Locked to its workspace folder. Never sees LLM keys.
- Native machines: you install the daemon and pair it. Docker / Daytona / E2B: the daemon is baked into the image and a **provider** creates the machine.

### 3. Messaging between agents
- **Direct message** — `send_message(to, text)` drops a message in the target's inbox tagged with the sender; the reply comes back the same way.
- **Group chat** — you + several agents. An agent replies when @mentioned or when it's the coordinator. A hop limit prevents loops.
- **Shared files** — hand-offs via a shared folder.
- **Coordinator pattern** — a "Chief of Staff" agent splits work and messages specialists.

### 4. Routines
A schedule, webhook or event simply drops a message in the agent's inbox. Same runner, same tools, same rules. No separate automation system.

### 5. Sentinel (safety)
A check that runs before risky actions (deleting, sending anything outward, spending, unknown commands). Outcome: **allow**, **deny**, or **ask you**. When it asks, the turn pauses and resumes once you answer.

### 6. Vault
LLM keys (and later website logins) are encrypted at rest on the server and injected only at the moment of use. The model never sees raw secrets.

### Two swap points
| Interface | Now | Later |
|---|---|---|
| `AgentRuntime` | pi (`pi-agent-core` + `pi-ai`) | Mastra or anything else |
| `ComputerProvider` | native, Docker | Daytona, E2B, … |

---

## Message flow

1. Client `POST`s a message with a `nonce` (retries never double-run). Server saves it, replies "accepted" immediately.
2. Message enters the agent's **inbox**.
3. **Runner** picks it up, loads SOUL + USER + MEMORY + skills + chat history, builds the system prompt.
4. **Runtime** (pi) calls the model. Text and thinking stream out as events.
5. Tool call → **Sentinel** check → **computer hub** → WebSocket → **daemon** on the agent's computer. Output streams back live.
6. Repeat until done. Turn ends as `done`, `stopped` or `error`. Agent may update `MEMORY.md`.
7. Every step is **saved first, then streamed** over SSE to all open clients. Reconnects resume with `Last-Event-ID`.
8. **Stop** / **steer** / **approve** go to the same runner mid-turn.

```
api/chats/$id/messages ─▶ core/agents/inbox ─▶ core/agents/runner ─▶ runtime/pi
        ─▶ tools/* ─▶ sentinel ─▶ computers/hub ─▶ (WS) ─▶ computer daemon handlers
every step ─▶ core/bus ─▶ api/chats/$id/events (SSE) ─▶ useEventStream ─▶ Chat UI
```

### Wires
| Link | Transport | Carries |
|---|---|---|
| Client ↔ Server | `POST` + one `SSE` stream | Commands: send, stop, steer, approve. Events (AG-UI shaped): text, thinking, tool start/output/end, status, approvals |
| Server ↔ Computer | One WebSocket opened by the computer | RPC: exec, read/write/list files, ping; streamed output |

---

## Security
- LLM keys stay on the server, encrypted (AES-GCM envelope).
- Each computer gets its own token via **pairing**: server shows a code → `computer connect <server> --code 1234`.
- Computers are confined to their workspace folder.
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
| UI components | **Opaline UI only** (`~/solin/opaline-ui`, grown from Spar's UI). Nothing outside it. |
| Desktop | Electron (Vite renderer, tsdown main/preload, sandboxed preload, `app://` protocol, token in OS keychain via `safeStorage`) |
| Auth | Better Auth (email + password, bearer tokens for every client; passkeys later) |
| Agent | `@earendil-works/pi-agent-core` + `@earendil-works/pi-ai` |
| Database | SQLite + Drizzle (Postgres when hosted) |
| Schemas | TypeBox (tools / events), Zod 4 (forms) |
| Live updates | SSE to clients, WebSocket to computers |
| Computers | Docker / OrbStack locally → Daytona / E2B |
| Later | Expo (mobile), Langfuse (traces) |

Runs on macOS, Windows and Linux (server and daemon are plain Node).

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
│  └─ computer/            the daemon that runs on every computer
│
└─ packages/
   ├─ client/              the whole client UI (built only from Opaline UI)
   ├─ brand/               product name, CLI name, data folder name
   ├─ protocol/            every message shape that crosses a wire
   ├─ db/                  database schema + client
   ├─ core/                THE BRAIN: agents, inbox, runner, messaging, sentinel, vault…
   ├─ runtime/             AgentRuntime interface + pi adapter (swap point)
   ├─ tools/               tools agents can use
   └─ providers/           create computers: docker, daytona, e2b (swap point)
```

### `packages/brand`
```
src/index.ts        export const brand = { name, slug, cliName, dataDirName, dockerImage }
```

### `packages/protocol` — shared types (TypeBox)
```
src/ids.ts          branded IDs: UserId, AgentId, ChatId, ComputerId, EventId
src/events.ts       events sent to clients (AG-UI shaped):
                    run.started/finished, text.delta, thinking.delta,
                    tool.started/output/finished, agent.status, approval.requested, message.from_agent
src/commands.ts     client → server: sendMessage{chatId,text,nonce}, stop, steer, approve/deny
src/computer.ts     server ↔ computer RPC: hello{os,shell,workspace}, exec, execOutput,
                    readFile, writeFile, listDir, ping; request/response envelope
src/agent.ts        AgentProfile, AgentStatus (idle|thinking|working|waiting|blocked|done)
src/index.ts        re-exports
```

### `packages/db` — Drizzle + SQLite
```
src/schema/auth.ts          Better Auth tables (users, sessions, accounts, passkeys)
src/schema/providers.ts     provider_credentials: userId, provider, encrypted blob, kind (apiKey|oauth)
src/schema/agents.ts        agents: id, userId, name, job, model, status, computerId, avatar
src/schema/computers.ts     computers: id, userId, name, kind (native|docker|daytona|e2b), os, status, tokenHash
src/schema/chats.ts         chats: id, kind (direct|group), title; chat_members: chatId, agentId|userId
src/schema/events.ts        events: id (sequence), chatId, agentId, type, payload JSON, createdAt  ← source of truth
src/schema/inbox.ts         inbox_items: agentId, from (user|agent|routine), chatId, text, nonce, state
src/schema/routines.ts      routines: agentId, trigger (cron|webhook|event), prompt, nextRunAt
src/schema/approvals.ts     approvals: agentId, action JSON, state (pending|allowed|denied), decidedAt
src/client.ts               opens the SQLite file in DATA_DIR, WAL mode
src/migrate.ts              runs migrations on startup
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
src/computer/shell.ts       shell: runs a command on the agent's computer, streams output
src/computer/files.ts       read_file, write_file, edit_file, list_dir (via the daemon)
src/agent/memory.ts         memory_read / memory_update: edit MEMORY.md, USER.md (enforces size limits)
src/agent/soul.ts           soul_update: agent refines its own SOUL.md (needs approval)
src/agent/skills.ts         skill_list / skill_read / skill_write
src/agent/messaging.ts      send_message(to, text), list_agents, post_to_group(chatId, text)
src/index.ts                registry: default tool set per agent
```

### `packages/providers` — swap point #2
```
src/types.ts        interface ComputerProvider { create(spec), start(id), stop(id), destroy(id) }
                    (creates the machine; the daemon inside connects back to the server)
src/docker.ts       starts the computer image with a workspace volume + pairing token
src/daytona.ts      creates a Daytona sandbox from our image (later)
src/e2b.ts          same for E2B (later)
src/index.ts        provider registry by kind
docker/Dockerfile   base Linux image + computer daemon preinstalled
```

### `packages/core` — the brain
```
src/server.ts               createCore(): wires everything, starts on boot
src/bus.ts                  event bus: save event to DB → fan out to SSE listeners (per chat / per user)

src/agents/service.ts       create / update / delete agent, assign computer, list
src/agents/home.ts          agent folder on disk: create, read/write SOUL/USER/MEMORY, skills
src/agents/templates/       SOUL.md, USER.md, MEMORY.md starter templates
src/agents/prompt.ts        builds system prompt: SOUL + USER + MEMORY + skills index + computer info
src/agents/inbox.ts         per-agent queue: enqueue (dedupe by nonce), process one at a time
src/agents/runner.ts        turn loop: take inbox item → load history → runtime.run →
                            stream events to bus → save → set status → next item
src/agents/status.ts        status changes + broadcast

src/messaging/direct.ts     agent → agent DM: deliver to target inbox, tag sender
src/messaging/groups.ts     group chats: members, who responds (@mention / coordinator), hop limit

src/computers/hub.ts        WebSocket server for daemons: auth, registry of online computers,
                            request/response with timeouts, streamed exec output
src/computers/pairing.ts    create pairing code → exchange for a computer token
src/computers/service.ts    create via provider, attach to agent, health

src/sentinel/policy.ts      rules: allow / deny / needs you (by tool risk + args)
src/sentinel/approvals.ts   pause the turn, emit approval.requested, resume on answer

src/vault/crypto.ts         AES-GCM envelope encryption with SECRET_KEY
src/vault/service.ts        save / get provider keys; used by runtime's getApiKey

src/routines/scheduler.ts   wakes due routines → message into the agent's inbox
src/routines/webhooks.ts    webhook trigger → inbox

src/index.ts                public API used by apps/server
```

### `apps/server` — Hono HTTP API
```
src/env.ts          loads .env, data folder, secrets (generated once into <data>/secrets.json if unset)
src/core.ts         the one createCore() instance
src/auth.ts         Better Auth: email + password, bearer plugin, sign-up closes after the owner
src/app.ts          routes:
                      GET  /api/setup                      first run?
                      *    /api/auth/*                     Better Auth
                      GET  /api/providers                  catalog + saved keys (hints only)
                      PUT/DELETE /api/providers/:id/key    save / remove a key
                      GET  /api/models                     models the user can use
                      GET/PUT /api/settings(/default-model)
                    later: chats/messages (POST), chats/events (SSE), runs/stop, approvals, computers/ws
src/index.ts        starts the server (127.0.0.1:3000 by default)
```

### `packages/client` — the client UI (Opaline UI only)
```
src/App.tsx               <ClientApp config>: providers, sign-in gate, hash router
src/config.tsx            ClientConfig { serverUrl, tokens, shell }; TokenStore; localStorage store for web
src/lib/client.ts         one client: Better Auth (bearer) + typed JSON API
src/lib/provider-icon.ts  pi provider id → Opaline ProviderIcon
src/screens/Login.tsx     first run = create owner; otherwise sign in
src/screens/Layout.tsx    top bar (window drag region, macOS traffic-light inset), nav, sign out
src/screens/Home.tsx      agents (empty for now) + "connect a provider" prompt
src/screens/Providers.tsx default model (Opaline ModelPicker) + provider keys
later: agents/, chat (Opaline AgentThread), computers, settings
src/styles.css            Tailwind + Opaline styles
```

### `apps/desktop` — Electron
```
src/main.ts          window, app:// protocol for the packaged UI, token storage via safeStorage, IPC
src/preload.ts       sandboxed bridge: window.desktop = { serverUrl, platform, tokens }
src/renderer/        index.html + main.tsx → <ClientApp shell="desktop">
scripts/dev.mjs      Vite (renderer HMR) + tsdown (main/preload) + Electron
```

### `apps/web` — browser
```
index.html + src/main.tsx   <ClientApp shell="web">, token in localStorage
vite.config.ts              dev proxy /api → server
```

### `apps/computer` — daemon (macOS, Windows, Linux, containers)
```
src/cli.ts               `connect <server> --code 1234`, `start`, `status`
src/config.ts            saved server URL + token + workspace path (OS config dir)
src/connection.ts        WebSocket to server: hello{os, shell, workspace}, reconnect with backoff
src/handlers/exec.ts     run command in the right shell (zsh/bash/PowerShell), stream output, kill on abort
src/handlers/files.ts    read/write/list, restricted to the workspace
src/sandbox.ts           path guard: refuses anything outside the workspace
```

---

## Runtime data

Server data folder (`~/.<brand>/` or a server volume):
```
data.db                         SQLite: users, agents, chats, events, inbox…
agents/
  <agentId>/
    SOUL.md                     who it is
    USER.md                     what it knows about you (size-limited)
    MEMORY.md                   what it has learned (size-limited)
    skills/<skill>/SKILL.md     its own skills
shared/
  skills/                       skills library for all agents
  files/                        shared drop folder for hand-offs
```

On each computer:
```
~/<brand>-workspace/   (or /workspace in containers) — where the agent's work happens
```

---

## Build order

1. **Foundation** — repo, brand, protocol, db, Better Auth login, vault, provider keys, model picker.
2. **Agents** — create agent (name, job, soul) + its folder, inbox, status.
3. **Chat** — runner + pi runtime, event bus, SSE, live text / thinking / tool cards, stop / steer.
4. **Computers** — daemon, pairing, native Mac, Docker; one computer per agent.
5. **Messaging** — agent-to-agent DMs, then group chats.
6. **Then** — Sentinel + approvals, routines, Daytona / E2B, computer live preview, connectors, desktop and mobile apps.

---

## References
- [xAI: Designing Grok Bot](https://x.ai/news/designing-grok-bot) · [Grok Bot docs](https://docs.x.ai/grok-bot/bots) · [Grok Bot internals (gist)](https://gist.github.com/wtfsayo/b80f74f4f64d18ced8c84502a23148fe)
- [Meta Muse review](https://www.eesel.ai/blog/meta-muse-agent-review)
- [pi-mono](https://github.com/badlogic/pi-mono)
