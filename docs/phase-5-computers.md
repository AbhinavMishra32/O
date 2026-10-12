# Phase 5 — Computers

**Status:** in progress (5.5 done; the cloud provider for 5.4 is still to come) · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-5--computers)

After this phase your agents have a real computer to work on. Each user gets a **cloud computer** that keeps working with the laptop closed, and, when they allow it, their **Mac**. Agents run commands, edit files and use a browser on a screen of their own. You can watch live and take over.

| # | Substep | What |
|---|---|---|
| 5.0 | [Skeleton](#50--skeleton) | the computer protocol, `MachineProvider`, the computer program: every type in its file |
| 5.1 | [Computer table](#51--computer-table) | `computer` rows: one cloud computer per user, desktops, tokens |
| 5.2 | [Computer program](#52--computer-program) | dial out, hello, answer requests, reconnect |
| 5.3 | [Hub](#53--hub) | the computers online now; request, stream, cancel |
| 5.4 | [Cloud provider](#54--cloud-provider) | Docker first, then Daytona; persistent disk; stop when idle, start on demand |
| 5.5 | [Shell and files](#55--shell-and-files) | `shell`, `read_file`, `write_file`, `edit_file`, `list_dir` |
| 5.6 | Screen | one screen per agent; the `screen` tool for computer use |
| 5.7 | Watch and take over | the live screen in the app; take over, hand back |
| 5.8 | Your Mac | the desktop app answers requests, with your approval for each |
| 5.9 | Computers UI | the Computers page |
| 5.10 | Evals + OSWorld | the benchmark harness and its first benchmark |

---

## What real products do

Researched before the phase (October 2026), from xAI's Grok Bot docs, Meta's Muse announcement, and coverage of OpenAI's Dots and Hark.

| | Grok Bot | Muse | Dots | Hark |
|---|---|---|---|---|
| Whose computer | **one per user**, all your Bots share it, each Bot its own screen | one dedicated VM per person | its own cloud computer | a dedicated virtual computer |
| On it | browser, files, terminal, desktop | browser, files, terminal | browser | browser, files, terminal |
| Lasts | persistent disk; stop keeps it; reset rebuilds from a snapshot | keeps working with the app closed | keeps working with the browser closed | — |
| You watch | open its screen, **take over** for passwords, 2FA, CAPTCHAs, payments | a log of past and planned actions | open it any time | a small window while it browses |
| Your computer | through the desktop app, **each command approved** by default | — | off your laptop unless you allow it | — |
| Secrets | app tokens stay on the server, never on the computer | kept apart; Muse never sees passwords | sensitive actions blocked | — |

What we take from it:

- **Computers belong to the user.** The VM is the wall between users. Your agents share its files and sign-ins, so separate agents are not a security boundary (xAI's docs say so outright).
- **A screen and a browser are the point**, not only a shell. So is watching it live and taking over for the steps only you should do.
- **Your Mac is opt-in, one command at a time.** You approve each command in the app. It isn't a second full computer.
- **No sandbox inside the VM.** The VM is the sandbox. What leaves it is Sentinel's job (Phase 7), as with Muse.

---

## The model

```text
 you: "build me a site"   →   agent calls shell   →   hub   →   (WebSocket)   →   your cloud computer runs it
                                     ▲                                                      │
                                     └──────────── output streams back, line by line ──────┘
```

- **One cloud computer per user**, made the first time an agent needs it. It has a persistent disk: `/workspace` for files, and home for browser sign-ins and shell config. It's stopped when idle (the disk stays) and started again on the next tool call.
- **Desktops** are your own machines, through the desktop app. Each command waits for your OK (Ask every time / Always allow / Never allow).
- **Any of your agents can use any of your computers.** The tools use the cloud computer unless the agent names a desktop.
- **Each agent gets its own screen** on the cloud computer, so several can browse at once.

---

## How it all connects

### The pieces

```mermaid
flowchart LR
  subgraph Server["apps/server"]
    Socket["/api/computers/connect<br/>(WebSocket)"]
  end

  subgraph Core["packages/core"]
    Tools["tools: shell, files, screen"]
    Service["computers/service.ts"]
    Hub["computers/hub.ts"]
  end

  subgraph Machines["packages/machines  (swap point #2)"]
    Provider["MachineProvider"]
    Docker["docker.ts"]
    Cloud["Daytona (5.4)"]
  end

  subgraph Protocol["packages/protocol"]
    Wire["computer.ts<br/>hello · request · chunk · reply · cancel"]
  end

  subgraph Program["packages/computer  (the computer program)"]
    Serve["serve.ts"]
    Handlers["handlers: shell · files · screen"]
  end

  CloudVM["apps/computer<br/>on the cloud computer"]
  Desktop["apps/desktop<br/>on your Mac"]

  Tools --> Service
  Tools --> Hub
  Service --> Provider
  Provider --> Docker
  Provider --> Cloud
  Socket --> Hub
  Hub -.-> Wire
  Serve -.-> Wire
  Serve --> Handlers
  CloudVM --> Serve
  Desktop --> Serve
  CloudVM -. dials .-> Socket
  Desktop -. dials .-> Socket
```

### Two swap points

| | Swaps | Today | Later |
|---|---|---|---|
| `MachineProvider` | what boots the cloud computer | Docker | Daytona (5.4), our own Firecracker machines |
| The computer protocol | what a computer is | the cloud computer program, the desktop app | anything that dials in and speaks it |

The tools only ever talk to the hub. A new provider is five methods, and a new kind of computer is a program that speaks the protocol.

### Who owns what

| | `packages/machines` | `packages/computer` | `packages/core` |
|---|---|---|---|
| Booting, stopping machines | ✓ | | |
| Running commands, files, screens | | ✓ | |
| Which computers a user has, starting on demand, idle stop | | | `computers/service.ts` |
| Who's online, request and reply | | | `computers/hub.ts` |
| The tools | | | `tools/` |

---

## Why it's shaped like this

- **Per user, not per agent.** This is what Grok Bot and Muse ship. It's one VM per user, not one per agent, and your agents can hand files to each other just by saving them.
- **The computer dials out.** Laptops and VMs sit behind NAT, and the server doesn't. In development a cloud VM can't reach `localhost`, so Docker comes first.
- **One program on every computer.** The cloud computer and the desktop app run the same `packages/computer`. They differ only in what they can do (the Mac has no `screen` in Phase 5) and in `approve`.
- **Capabilities come from the computer.** It says `shell`, `files`, `screen` in its hello, and the tools offer only those.
- **Edits happen on the computer.** `files.edit` replaces the text where the file is, so nothing changes in between.
- **Nothing secret on a computer.** Model keys, memory and connector tokens stay on the server. You type passwords yourself in a takeover (Phase 7 adds the filler).

---

## 5.0 — Skeleton

### What it does

Creates the files below with their header comments and types. Bodies throw "not built yet". Nothing changes for the app. Typecheck and the existing tests still pass.

### Where everything lives

```text
packages/protocol/src/computer.ts    the computer protocol: hello, welcome, request, chunk, reply, cancel;
                                     ComputerMethods: shell.run, files.read/write/edit/list,
                                     screen.open/capture/act/view; ScreenAction       built 5.2, 5.5–5.7

packages/machines/                   (new) swap point #2
  src/provider.ts                    MachineProvider, MachineSpec, MachineInfo, MachineState
  src/docker.ts                      DockerProvider                                   built 5.4
  src/index.ts

packages/computer/                   (new) the computer program
  src/handler.ts                     Handler, HandlerCall, Handlers, HandlerError     built 5.2
  src/connection.ts                  ServerConnection: dial out, hello, reconnect     built 5.2
  src/serve.ts                       serveComputer: approve → handler → chunks → reply   built 5.2
  src/handlers/shell.ts              shell.run                                        built 5.5
  src/handlers/files.ts              files.*                                          built 5.5
  src/handlers/screen.ts             screen.*                                         built 5.6, 5.7
  src/index.ts

apps/computer/                       (new) on a cloud computer
  src/main.ts                        reads O_SERVER_URL, O_COMPUTER_TOKEN; serveComputer
```

Each substep adds its own core and server files (the table, the hub, the service, the tools, the routes) as it's built.

### Reading order

1. [packages/protocol/src/computer.ts](../packages/protocol/src/computer.ts): what's said on the wire. Everything else serves this.
2. [packages/machines/src/provider.ts](../packages/machines/src/provider.ts), then [docker.ts](../packages/machines/src/docker.ts): how a machine is booted.
3. [packages/computer/src/handler.ts](../packages/computer/src/handler.ts), then [serve.ts](../packages/computer/src/serve.ts) and [connection.ts](../packages/computer/src/connection.ts): how a computer answers.
4. [handlers/shell.ts](../packages/computer/src/handlers/shell.ts), [files.ts](../packages/computer/src/handlers/files.ts), [screen.ts](../packages/computer/src/handlers/screen.ts): what it can do.
5. [apps/computer/src/main.ts](../apps/computer/src/main.ts): how it starts on a cloud computer.

### What's next

**5.1 Computer table:** the `computer` rows, one cloud computer per user and their desktops, and tokens. Everything else looks computers up there.

---

## 5.1 — Computer table

### What it does

Every user can now have computers, saved in the database. There's one **cloud computer** per user, made the first time it's asked for, and **desktops**, one per machine the desktop app connects from. Nothing boots or connects yet: the machine comes in 5.4 and the connection in 5.2–5.3. This is the record they'll all look computers up in.

### How it works

**The table** ([schema/computers.ts](../packages/db/src/schema/computers.ts), migration `0007_computers.sql`). One `computer` table for both kinds:

| Column | Cloud | Desktop |
|---|---|---|
| `userId`, `kind`, `name`, `os`, `lastSeenAt` | ✓ | ✓ |
| `provider`, `machineId` | which provider booted it, its id there (5.4) | — |
| `tokenHash` | SHA-256 of the token it dials in with | — |
| `deviceId` | — | the desktop app's own id for the machine |
| `policy` | — | `ask` (default), `always` or `never` |

Two indexes do the rules: **one cloud computer per user** is a unique index on `user_id` limited to `kind = 'cloud'`, and **one row per desktop** is a unique `(user_id, device_id)`.

**The service** ([computers/service.ts](../packages/core/src/computers/service.ts)), `core.computers`:

```text
cloud("alice")                → finds her cloud computer, or makes the row (first use)
issueCloudToken("alice")      → 32 random bytes; saves only the SHA-256; returns the token once
authenticate(token)           → { computerId, userId } or null       (the hub uses it in 5.3)
registerDesktop("alice", { deviceId, name, os })
                              → the first time: a new row, policy "ask"
                                after that:    the same row, name / OS / last seen updated, policy kept
setPolicy · removeDesktop · list · get
```

Every method takes the userId and filters by it, so someone else's computer is "not found".

### The ideas in there

- **A token is stored as its hash.** If the database leaks, nobody can dial in as your computer. SHA-256 is enough because the token is 32 random bytes. Password hashes (scrypt) are slow on purpose to stop guessing, and there's nothing to guess here.
- **Issuing a new token replaces the old one.** Each boot (5.4) gets a fresh token, so an old machine image can't come back.
- **"Get or make" without a race.** Two requests asking for the cloud computer at once both try to insert. The unique index lets one row in, `ON CONFLICT DO NOTHING` quietly drops the other, and both read the same row back.
- **Desktops are found by device id, not made again.** Signing in again on the same Mac updates its row and keeps the policy you chose.
- **"Online" isn't a column.** Whether a computer is connected only lives in the hub (5.3). Storing it would go stale on every restart.

### Tests

[computers.test.ts](../packages/core/test/computers.test.ts):
- there are no computers until one is needed;
- the cloud computer is made once, and a second is refused by the database;
- the newest token works and old or made-up ones don't, with only the hash stored;
- a desktop is registered once, updated when it connects again, and keeps its policy;
- the cloud computer has no policy;
- removing a desktop works;
- one user never reaches another's computers.

### Reading order

1. [packages/db/src/schema/computers.ts](../packages/db/src/schema/computers.ts): the table and its two rules.
2. [packages/db/drizzle/0007_computers.sql](../packages/db/drizzle/0007_computers.sql): the same, as SQL.
3. [packages/core/src/computers/service.ts](../packages/core/src/computers/service.ts): `cloud`, then `issueCloudToken` and `authenticate`, then `registerDesktop`.
4. [packages/core/test/computers.test.ts](../packages/core/test/computers.test.ts).
5. [packages/core/src/index.ts](../packages/core/src/index.ts): `core.computers`.

### What's next

**5.2 Computer program:** `packages/computer` comes alive. It dials the server, says hello, answers requests and reconnects when the line drops. That's the other end of the wire the hub (5.3) will hold.

---

## 5.2 — Computer program

### What it does

`packages/computer` now works. Given a server address, a token and some handlers, it dials in, says hello, answers requests (streaming output, Stop, refusals) and reconnects when the line drops. The handlers themselves (shell, files, screen) are still stubs: they come in 5.5–5.6. There's no server end yet either (5.3), so the tests use a small fake one.

### How it works

**[connection.ts](../packages/computer/src/connection.ts)** holds the line:

```text
new WebSocket(url, { headers: { Authorization: "Bearer <token>" } })
  open      → send hello { os, arch, hostname, home, capabilities }
  welcome   → connected; the wait between tries goes back to the start
  request / cancel → handed to serve.ts
  close     → tell serve.ts (it stops what was running)
              code 4401 (token refused) → stop for good
              anything else → wait, then connect again
```

The wait doubles after each failure (1 s, 2 s, 4 s … up to 30 s) and is a random point in the upper half of that.

**[serve.ts](../packages/computer/src/serve.ts)** answers:

```text
request { id: 7, method: "shell.run", params }
  no handler for that method   → reply { id: 7, error: { code: "unsupported" } }
  approve(request) says no     → reply { id: 7, error: { code: "denied" } }     (your Mac, 5.8)
  handler(params, { signal, chunk })
    chunk("…")                 → chunk { id: 7, data: "…" }   any number of times
    returns                    → reply { id: 7, result }
    throws HandlerError        → reply { id: 7, error: { message, code } }       as the handler said
    throws after Stop          → reply { id: 7, error: { code: "cancelled" } }
cancel { id: 7 }               → aborts that handler's signal
line drops                     → aborts every handler still running
```

**Capabilities come from the handlers.** `hello.capabilities` lists `shell` if there's a `shell.run` handler, `files` if there's `files.read`, and `screen` if there's `screen.open`. [handlers/index.ts](../packages/computer/src/handlers/index.ts) picks them: `computerHandlers({ home, screen: true })` on a cloud computer, `screen: false` on a Mac.

**[apps/computer/src/main.ts](../apps/computer/src/main.ts)** is the cloud computer's entry. It reads `O_SERVER_URL` and `O_COMPUTER_TOKEN`, serves, logs when the line comes and goes, and exits if the token is refused.

### The ideas in there

- **Dial out, always.** The computer opens the connection, so a VM with no public address or a laptop behind a router works without any port opened.
- **Exponential backoff with jitter.** Doubling stops a dead server being hammered. The random part spreads out a thousand computers that all lost the server at once, so they don't all come back in the same second (the "thundering herd").
- **Request ids.** Many requests can run at once on one socket; the id ties every chunk and the reply to its request.
- **An `AbortSignal` per request.** Stop, a dropped line and (later) timeouts all become the same thing for a handler: its signal aborts.
- **A refused token is final.** Retrying with the same wrong token can't work. The server closes with code 4401 (WebSocket codes 4000–4999 are free for apps), and the program stops.
- **The `ws` library** for the connection. Node's built-in WebSocket can send headers too, but its types don't say so, and the server side (5.3) will use `ws` anyway.

### Tests

[serve.test.ts](../packages/computer/test/serve.test.ts), against a fake server:
- it dials in with its token and says what it can do;
- it streams a request's output, then replies once;
- a missing handler is `unsupported`, and a handler's own error passes through as it is;
- Stop cancels a request;
- `approve` is asked, and a no is `denied`;
- a dropped line reconnects, says hello again, and stops what was running;
- a refused token stops the retries;
- the waits double, stay in the upper half, and never pass the maximum.

### Reading order

1. [packages/protocol/src/computer.ts](../packages/protocol/src/computer.ts): the messages again, plus `COMPUTER_CLOSE_UNAUTHORIZED` and the `unsupported` code.
2. [packages/computer/src/connection.ts](../packages/computer/src/connection.ts): `connect`, `receive`, `dropped`, then `retryDelay`.
3. [packages/computer/src/serve.ts](../packages/computer/src/serve.ts): `serveComputer`, then `answer` → `run` → `errorOf`, then `helloFor`.
4. [packages/computer/src/handlers/index.ts](../packages/computer/src/handlers/index.ts): which handlers a computer gets.
5. [apps/computer/src/main.ts](../apps/computer/src/main.ts): the cloud computer's entry.
6. [packages/computer/test/serve.test.ts](../packages/computer/test/serve.test.ts): the fake server, then each test.

### What's next

**5.3 Hub:** the server's end of the line. It accepts computers on `/api/computers/connect`, checks their token (5.1), keeps track of who's online, sends requests, collects chunks and replies, and cancels on Stop. After 5.3 the server can run something on a real connected computer.

---

## 5.3 — Hub

### What it does

The server's end of the line. A cloud computer with a valid token can now dial in to `/api/computers/connect`, and core can send it requests and get answers back, with output streaming as it comes. No agent uses it yet: the tools arrive in 5.5. Desktops will dial in here too in 5.8.

### How it works

**[computer-socket.ts](../apps/server/src/computer-socket.ts)** (server) takes the connection:

```text
HTTP upgrade on /api/computers/connect, "Authorization: Bearer <token>"
  core.computers.authenticate(token)
    null   → accept, then close 4401        (the program stops trying, 5.2)
  first message within 10 s
    not a hello, or another protocol version → close 4400
  hello  → core.computers.connected(…)      OS and last-seen saved, name returned
         → core.hub.attach(identity, hello, link)
         → welcome { computerId, name }
  later messages → attached.receive(message)
  close          → attached.detach()
every 30 s: ping; no pong since the last ping → cut it (a lid shut, a VM gone)
```

It's plain `ws` on the HTTP server's upgrade event, outside Hono. Computers aren't signed-in users, so none of the API's middleware applies to them. [index.ts](../apps/server/src/index.ts) turns it on next to the HTTP API, on the same port.

**[hub.ts](../packages/core/src/computers/hub.ts)** (core) keeps one connection per computer:

```text
hub.request("dana", cloudId, "shell.run", { command: "ls" }, { signal, onChunk, timeoutMs })
  not connected, or not Dana's   → rejects "offline"
  request { id: 12 } sent; waits in `pending` under id 12
  chunk { id: 12 }   → onChunk(data)
  reply { id: 12 }   → resolves with result, or rejects with the computer's error (ComputerRequestError)
  signal aborts      → cancel { id: 12 } sent, rejects "cancelled" at once
  timeoutMs passes   → the same, "timeout"
  computer goes away → every pending request rejects "offline"
```

If the same computer connects again while its old line is still open (it lost the line before the server noticed), the new connection wins: the old one is closed with 4000 and its requests fail.

### The ideas in there

- **The hub doesn't know about WebSockets.** It gets a `link` (`send`, `close`) and is handed what arrives. So it's tested with plain objects, and the transport could change without touching it.
- **Stop doesn't wait for the computer.** The agent should stop at once. The cancel still goes to the computer, which kills the process. If its reply comes later, it's for an id nobody's waiting on, and it's dropped.
- **Request ids only go up, across every computer**, so a late reply can never be mistaken for a newer request.
- **Heartbeats.** TCP can stay "open" for a long time after the other side is gone. A ping every 30 s, and cutting what didn't answer, keeps "online" honest.
- **Refuse after accepting.** A browser-style client can't see an HTTP 401 on a WebSocket upgrade: it only sees a failed connection, and would retry. Accepting and then closing with 4401 tells it why.
- **Someone else's computer looks offline**, the same rule as "not found" in the API: ids reveal nothing.

### Tests

- [hub.test.ts](../packages/core/test/hub.test.ts), the hub on its own:
  - who's online, and whose;
  - request → chunks → reply;
  - the computer's own errors pass through;
  - Stop sends a cancel and doesn't wait;
  - timeouts;
  - a late reply is ignored;
  - a computer going away fails what was waiting;
  - someone else's computer is offline;
  - a newer connection replaces an older one.
- [apps/server/test/computers.test.ts](../apps/server/test/computers.test.ts), the real program from 5.2 against the real server:
  - it connects with a token from 5.1 and runs a request through the hub, output and all;
  - another user can't reach it;
  - a wrong token is refused and it stops trying;
  - it goes offline when it disconnects.

### Reading order

1. [apps/server/src/computer-socket.ts](../apps/server/src/computer-socket.ts): `acceptComputers` (token, upgrade, heartbeat), then `greet` (hello → attach → welcome).
2. [packages/core/src/computers/hub.ts](../packages/core/src/computers/hub.ts): `attach`, then `request` (and its `finish` / `giveUp`), then `receive` → `settle`, then `drop`.
3. [packages/core/src/computers/service.ts](../packages/core/src/computers/service.ts): the new `connected`.
4. [apps/server/src/index.ts](../apps/server/src/index.ts): where it's switched on.
5. [packages/core/test/hub.test.ts](../packages/core/test/hub.test.ts), then [apps/server/test/computers.test.ts](../apps/server/test/computers.test.ts).

### What's next

**5.4 Cloud provider:** booting the cloud computer for real. `DockerProvider` first: our image with the computer program in it, started with a fresh token, stopped when idle with its disk kept, and started again on the next request. Then the cloud provider: Daytona.

---

## 5.4 — Cloud provider

### What it does

Your cloud computer now really boots. The first time something needs it, O makes a machine for it: for now a Docker container on the server's computer, from our image. The machine starts the computer program, which dials in (5.2–5.3). When nothing has been asked of it for 15 minutes it's stopped, keeping its disk, and the next request starts it again. The cloud provider, Daytona, plugs into the same `MachineProvider` next.

### The architecture, in plain words

There are three layers, and each only talks to the one below it.

1. **`CloudMachines` decides.** It's the only part that knows the rules: the cloud computer must be running when someone needs it, and stopped after 15 quiet minutes. It never runs a Docker command and never touches a socket. It asks the others.
2. **Three helpers do one thing each:**
   - `ComputerService` remembers: which machine the computer runs on, and its token (the database row).
   - `ComputerHub` knows what's happening right now: whether the computer is connected, whether it's busy, and when it last did anything. It can also wait until a computer connects.
   - `MachineProvider` boots machines: create, start, stop, destroy, info.
3. **`DockerProvider` is one `MachineProvider`.** It turns those five verbs into `docker` commands. A cloud provider will be another class with the same five verbs. Nothing above it changes.

**What lasts where:**
- The database row says which machine is Dana's.
- The Docker volumes hold her files.
- The hub's memory holds who's connected now, and forgets it on restart.

The machine itself is disposable. It can be stopped, started, or even deleted and made again, and nothing is lost.

**Who starts what:**
- **Startup:** the server builds the provider from its config (`COMPUTER_PROVIDER`) and starts the once-a-minute idle check.
- **On demand:** a route (later, an agent's tool) calls `ensureRunning` when it needs the computer.
- **Connecting:** the computer program inside the machine dials in on its own (5.2–5.3). That hello is what finishes `ensureRunning`.

### Classes

```mermaid
classDiagram
  direction LR

  class CloudMachines {
    -computers: ComputerService
    -hub: ComputerHub
    -setup: CloudSetup or null
    -starting: Map~computerId, Promise~
    +ensureRunning(userId) ComputerInfo
    +stop(userId)
    +stopIdle(now)
    +startIdleStops() stop function
    -boot(userId, computerId)
    -create(userId, computerId, setup)
  }

  class CloudSetup {
    +provider: MachineProvider
    +serverUrl: string
  }

  class MachineProvider {
    <<interface>>
    +kind: string
    +create(spec) MachineInfo
    +start(id)
    +stop(id)
    +destroy(id)
    +info(id) MachineInfo
  }

  class DockerProvider {
    +kind = "docker"
    -image: string
    -run: DockerRunner
  }

  class MachineSpec {
    +name: string
    +env: O_SERVER_URL, O_COMPUTER_TOKEN
  }

  class MachineInfo {
    +id: string
    +state: starting, running, stopping, stopped, error or gone
  }

  class ComputerService {
    +cloud(userId) ComputerInfo
    +issueCloudToken(userId) token
    +machine(userId, id) MachineRecord
    +saveMachine(userId, id, MachineRecord)
    +authenticate(token) ComputerIdentity
    +connected(identity, os) name
  }

  class ComputerHub {
    -connections: Map~computerId, Connection~
    -waiters: Map~computerId, Set~
    +attach(identity, hello, link)
    +isOnline(userId, id) boolean
    +request(userId, id, method, params)
    +idle(idleMs, now) OnlineComputer[]
    +waitUntilOnline(userId, id, timeoutMs)
    -wakeWaiters(identity)
  }

  class Connection {
    +computer: OnlineComputer
    +pending: Map~id, PendingRequest~
    +lastActiveAt: ms
  }

  CloudMachines --> ComputerService : reads and saves the machine
  CloudMachines --> ComputerHub : online? idle? wait for hello
  CloudMachines --> CloudSetup
  CloudSetup --> MachineProvider
  DockerProvider ..|> MachineProvider : implements
  MachineProvider ..> MachineSpec : create takes
  MachineProvider ..> MachineInfo : returns
  ComputerHub *-- Connection : one per computer
```

`apps/server` creates the `DockerProvider` (in `core.ts`, from `COMPUTER_PROVIDER`). Its routes call `CloudMachines`, and its WebSocket hands connections to `ComputerHub`.

### First use, in order

```mermaid
sequenceDiagram
  autonumber
  participant Route as POST /cloud/start
  participant CM as CloudMachines
  participant CS as ComputerService
  participant Docker as DockerProvider
  participant Hub as ComputerHub
  participant Box as container: computer program

  Route->>CM: ensureRunning("dana")
  CM->>CS: cloud("dana")
  CM->>Hub: isOnline? (no)
  Note over CM: nothing in `starting`: this call boots,<br/>its promise goes into `starting`
  CM->>CS: machine() → none yet
  CM->>CS: issueCloudToken() → token (only its hash is stored)
  CM->>Docker: create({ name, env: server URL + token })
  Docker->>Box: docker run … -v home -v workspace o-computer
  CM->>CS: saveMachine(docker, o-computer-c1)
  CM->>Hub: waitUntilOnline(90 s)
  Box->>Hub: dials in with the token, hello (5.2–5.3) → attach
  Hub-->>CM: wakeWaiters → resolved
  Note over CM: `starting` cleared
  CM-->>Route: the connected computer
```

The next time, step 5 finds the machine. `info` says `stopped`, and `start` replaces steps 6–9. A second caller during a boot skips everything and awaits the promise in `starting`.

### A machine's life

```mermaid
stateDiagram-v2
  [*] --> NoMachine
  NoMachine --> Running : ensureRunning → create (docker run)
  Running --> Stopped : 15 quiet minutes (stopIdle) or Stop → docker stop
  Stopped --> Running : ensureRunning → start (docker start)
  Running --> Gone : deleted outside O (docker rm)
  Stopped --> Gone : deleted outside O
  Gone --> Running : ensureRunning → create again, same name, same volumes
  Running --> [*] : destroy (container and volumes)
  Stopped --> [*] : destroy
```

The volumes (`home`, `workspace`) live through every arrow except `destroy`.

### How it works

**The image** ([apps/computer/image/Dockerfile](../apps/computer/image/Dockerfile)):

```text
pnpm --filter @app/computer-program image
  tsdown         bundles the computer program and `ws` into dist/main.mjs (no node_modules needed)
  docker build   node:26-slim + git, curl, procps, python3 + a normal user "agent" + the bundle → image "o-computer"
```

**The provider** ([packages/machines/src/docker.ts](../packages/machines/src/docker.ts)) runs the `docker` command:

```text
create   docker run -d --init --name o-computer-<id> -e O_SERVER_URL=… -e O_COMPUTER_TOKEN=…
                    -v o-computer-<id>-home:/home/agent -v o-computer-<id>-workspace:/workspace
                    --add-host host.docker.internal:host-gateway o-computer
start    docker start o-computer-<id>
stop     docker stop  o-computer-<id>       (the two volumes keep the disk)
info     docker inspect → running / stopped / starting / error, or "gone" if Docker has no such container
destroy  docker rm -f, then both volumes
```

**Starting on demand** ([computers/cloud-machines.ts](../packages/core/src/computers/cloud-machines.ts)), `core.machines.ensureRunning("dana")`:

```text
connected already            → done
no machine yet               → issueCloudToken (5.1) → provider.create(env: server URL + token) → save provider + machine id
stopped / error              → provider.start
gone                         → create again (the same name, so Docker's volumes bring the disk back)
starting / running           → nothing; it's on its way
then                         → hub.waitUntilOnline(…, 90 s): resolves when the computer says hello
```

Two callers at once share one boot: the second waits on the first's promise.

**Stopping when idle.** The hub now notes when each connection was last active: when it connected, and when a request started or ended. `hub.idle(15 min)` lists connected computers with nothing running and nothing since. Every minute `stopIdle` stops the cloud ones among them. A long build keeps its computer awake however long it runs, because a request is still pending.

**Server wiring:**
- [config.ts](../apps/server/src/config.ts) adds `COMPUTER_PROVIDER` (`docker` or `none`), `COMPUTER_IMAGE` and `COMPUTER_SERVER_URL` (by default `ws://host.docker.internal:<port>/api/computers/connect`).
- [core.ts](../apps/server/src/core.ts) builds the provider.
- [index.ts](../apps/server/src/index.ts) starts the idle checks.
- [routes/computers.ts](../apps/server/src/routes/computers.ts) adds `GET /api/computers`, `POST /api/computers/cloud/start` and `POST /api/computers/cloud/stop`, for the Computers page (5.9) and for trying it out.

### The ideas in there

- **The disk is volumes, the rest is the image.** Home and `/workspace` live in named volumes, so a new image (new tools, a fixed bug) never touches anyone's files. That's Grok Bot's split too: files and sign-ins survive, hand-installed system packages may not.
- **One file in the image.** Node can't strip TypeScript types inside `node_modules`, so the program is bundled into one JavaScript file. The image needs nothing but Node.
- **A fresh token per machine.** Creating a machine issues a new token, so an old machine (or a copy of its env) can't get back in.
- **Idle comes from the hub**, which already sees every request. Nothing else has to remember to say "I used it".
- **The provider can lose a machine.** Someone runs `docker rm`, or a cloud provider deletes an old sandbox. "gone" makes a new one instead of failing forever.

### Tests

- [machines/test/docker.test.ts](../packages/machines/test/docker.test.ts), with a fake `docker` command:
  - the exact `docker run` it builds;
  - start and stop;
  - Docker's statuses read as ours;
  - a missing container is "gone";
  - other errors pass through;
  - destroy removes the volumes even if the container is already gone.
- [core/test/cloud-machines.test.ts](../packages/core/test/cloud-machines.test.ts), with a fake provider whose machines attach themselves to the hub using the token they were given:
  - created the first time, with a token that works;
  - left alone when connected;
  - started (not made again) after a stop;
  - made again when gone;
  - two calls at once boot once;
  - refused without a provider;
  - stopped when idle, but never while a command runs or before 15 minutes.
- [hub.test.ts](../packages/core/test/hub.test.ts) adds:
  - waiting for a computer to connect (only its own user's);
  - giving up after the time given;
  - `idle`.

### Reading order

1. [apps/computer/image/Dockerfile](../apps/computer/image/Dockerfile) and [tsdown.config.ts](../apps/computer/tsdown.config.ts): what a cloud computer is.
2. [packages/machines/src/docker.ts](../packages/machines/src/docker.ts): `create`, then `info` → `stateOf`.
3. [packages/core/src/computers/cloud-machines.ts](../packages/core/src/computers/cloud-machines.ts): `ensureRunning` → `boot` → `create`, then `stopIdle`.
4. [packages/core/src/computers/hub.ts](../packages/core/src/computers/hub.ts): `waitUntilOnline`, `wakeWaiters`, `idle`, and `lastActiveAt` in `request`.
5. [apps/server/src/core.ts](../apps/server/src/core.ts), [config.ts](../apps/server/src/config.ts), [routes/computers.ts](../apps/server/src/routes/computers.ts).
6. The tests, in the order above.

### What's next

**The cloud provider**, behind the same `MachineProvider`. Then **5.5 Shell and files**: the agent's first computer tools, which call `ensureRunning` and then the hub.

---

## 5.5 — Shell and files

### What it does

Agents can now work on their cloud computer. Every agent has five new tools: `shell`, `read_file`, `write_file`, `edit_file` and `list_dir`. The first call starts the computer if it's off (5.4). A command's output streams into the chat while it runs, and Stop kills it.

### The architecture, in plain words

A tool call now crosses three places: the server, the wire and the computer.

1. **On the server, the tools are thin.** A tool only knows two things: which computer method it calls (`shell` → `shell.run`, `read_file` → `files.read`…) and how to put the answer into words for the model. It hands the call to `CloudComputer`.
2. **`CloudComputer` gets the call to the machine.** It calls `ensureRunning` (start it if it's off), then `hub.request` with the turn's Stop signal. If anything goes wrong in a way the agent should hear about, the error comes back as text the model reads: the computer is off, the file isn't there, the text appears twice. It doesn't become a failed run.
3. **On the computer, the handlers do the real work.** `shellHandler` runs the command in its own process group and streams what it prints. `fileHandlers` read, write, edit and list, and explain their mistakes in words.

The wire between steps 2 and 3 is 5.2–5.3, unchanged.

**Who does what:**
- Words for the chat ("Reading index.html"): the tool.
- Starting the computer: `CloudComputer`, through `CloudMachines`.
- Stop: the turn's signal → hub cancel → the handler kills the process group.
- Output cut to size: the tool. That's 30,000 characters for the model, cut in the middle; 60,000 for a file read.
- Exact-once edits: the handler, on the computer, so nothing changes between the read and the write.

### Classes

```mermaid
classDiagram
  direction LR

  class ToolDef {
    <<interface>>
    +name
    +description
    +params
    +risk
    +activity(args) words
    +run(args, context) ToolResult
  }

  class ShellTool {
    name = "shell"
    risk = destructive
    run: shell.run, output cut in the middle
  }
  class ReadFile {
    name = "read_file"
    run: files.read, with line numbers
  }
  class WriteFile {
    name = "write_file"
    run: files.write
  }
  class EditFile {
    name = "edit_file"
    run: files.edit
  }
  class ListDir {
    name = "list_dir"
    run: files.list
  }

  class CloudComputer {
    -machines: CloudMachines
    -hub: ComputerHub
    +request(context, method, params, onChunk) result
  }

  class CloudMachines {
    +ensureRunning(userId)
  }
  class ComputerHub {
    +request(userId, id, method, params, signal, onChunk)
  }

  class shellHandler {
    <<on the computer>>
    spawn $SHELL -lc, own process group
    chunks: stdout and stderr
    Stop or timeout: SIGTERM, then SIGKILL
  }
  class fileHandlers {
    <<on the computer>>
    files.read, files.write, files.edit, files.list
  }

  ShellTool ..|> ToolDef
  ReadFile ..|> ToolDef
  WriteFile ..|> ToolDef
  EditFile ..|> ToolDef
  ListDir ..|> ToolDef
  ShellTool --> CloudComputer
  ReadFile --> CloudComputer
  WriteFile --> CloudComputer
  EditFile --> CloudComputer
  ListDir --> CloudComputer
  CloudComputer --> CloudMachines : start it if off
  CloudComputer --> ComputerHub : send the request
  ComputerHub ..> shellHandler : over the WebSocket
  ComputerHub ..> fileHandlers : over the WebSocket
```

### One shell call, in order

```mermaid
sequenceDiagram
  autonumber
  participant Model
  participant Tool as shell tool
  participant CC as CloudComputer
  participant CM as CloudMachines
  participant Hub as ComputerHub
  participant H as shellHandler (on the computer)
  participant Chat as the chat

  Model->>Tool: shell({ command: "npm test" })
  Tool->>CC: request(context, "shell.run", { command, timeoutMs })
  CC->>CM: ensureRunning(user)
  CM-->>CC: connected (started first if it was off)
  CC->>Hub: request(…, signal, onChunk)
  Hub->>H: request { id, shell.run }
  loop while it prints
    H-->>Hub: chunk
    Hub-->>Tool: onChunk → output += data
    Tool-->>Chat: progress(latest output)
  end
  H-->>Hub: reply { exitCode: 0 }
  Hub-->>Tool: result
  Tool-->>Model: output (cut in the middle if long) + "[exit code 0]"
```

**On Stop:** the signal aborts. The hub sends `cancel` and rejects at once, and the tool returns what was printed plus `[Stopped.]`. On the computer, the handler sends SIGTERM to the command's whole process group, then SIGKILL 2 s later.

### The ideas in there

- **A process group per command.** `npm test` starts node, which may start more. Killing only `npm` would leave the rest running. `detached: true` gives the command its own group, and `kill(-pid)` stops all of it.
- **Background servers write to a file.** A process left running in the background keeps the shell's output open, so the command would never finish. The tool's description tells the model to run them like `npm run dev > dev.log 2>&1 &`.
- **Cut in the middle.** Long output keeps its first quarter (what ran) and its last three quarters (how it ended, the errors). The middle is usually the least useful part.
- **Line numbers on reads, none in edits.** Numbers help the model point at lines. `edit_file` matches exact text, so the model is told to copy it without the numbers. It's the same as Anthropic's text editor tool.
- **Errors are for the model.** "No such file or folder: notes.md" or "This text appears 2 times" comes back as a tool result it can act on. Only a bug fails the call.
- **`replace` with a function.** `content.replace(old, () => new)` keeps `$&` and `$1` in the new text as typed. With a plain string, JavaScript would treat them as patterns.

### Tests

- [computer/test/handlers.test.ts](../packages/computer/test/handlers.test.ts), for real (a temp folder, a real shell):
  - the output, the exit code and the folder it runs in;
  - Stop kills the command and the child it started;
  - timeouts;
  - write makes missing folders, and read reads it back;
  - edit: once, twice, or not found;
  - `$` patterns survive an edit;
  - list puts folders first;
  - error wording.
- [core/test/computer-tools.test.ts](../packages/core/test/computer-tools.test.ts), end to end without Docker: a fake provider "boots" an in-process computer that answers with the real handlers.
  - The shell starts the computer on first use, streams live, and returns the exit code.
  - Failures, timeouts and Stop.
  - The file tools write, read with line numbers, list and edit.
  - Mistakes come back as errors the model reads.
  - The words each tool shows.

### Tried for real

The real server pieces, real Docker and the real tools ran against a scratch database (no model), on Docker Desktop:

| | |
|---|---|
| First `shell` call | booted the container and answered in 0.6 s: user `agent`, in `/workspace`, Linux, Node 26, git |
| `write_file` → `edit_file` → `read_file` → `list_dir` | about 1–3 ms each once it's up |
| An `edit_file` with text that isn't there | came back as an error the model can read |
| Stop on `sleep 60` after 1 s | `[Stopped.]`; afterwards only `docker-init` and the program were left running |
| Stop the machine | offline in 0.15 s |
| The next call | started it again in 0.13 s, and `notes.md` was still there |

The run found two things, both fixed:
- **`ps` was missing.** The slim image has no `procps`, so it's added.
- **Node ran as process 1.** It didn't reap orphaned background processes, and `docker stop` took 3 s. `docker run --init` puts a tiny init in front: stopping now takes 0.15 s.

### Reading order

1. [packages/computer/src/handlers/shell.ts](../packages/computer/src/handlers/shell.ts), then [paths.ts](../packages/computer/src/paths.ts) and [handlers/files.ts](../packages/computer/src/handlers/files.ts): what runs on the computer.
2. [packages/core/src/tools/cloud-computer.ts](../packages/core/src/tools/cloud-computer.ts): how a tool reaches it.
3. [packages/core/src/tools/shell-tool.ts](../packages/core/src/tools/shell-tool.ts), then [file-tools.ts](../packages/core/src/tools/file-tools.ts): what the model sees.
4. [packages/core/src/index.ts](../packages/core/src/index.ts): the tools join every agent when cloud computers are set up.
5. The tests: handlers first, then the tools.

### What's next

**5.6 Screen:** a desktop on the cloud computer, a screen per agent, and a `screen` tool for computer use. The image grows a display server, a window manager, a browser and a VNC server. Daytona, the cloud provider for 5.4, still needs an API key to build against.
