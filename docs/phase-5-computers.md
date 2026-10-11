# Phase 5 — Computers

**Status:** in progress (5.3 done) · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-5--computers)

After this phase your agents have a real computer to work on. Each user gets a **cloud computer** that keeps working with the laptop closed, and, when they allow it, their **Mac**. Agents run commands, edit files and use a browser on a screen of their own. You can watch live and take over.

| # | Substep | What |
|---|---|---|
| 5.0 | [Skeleton](#50--skeleton) | the computer protocol, `MachineProvider`, the computer program: every type in its file |
| 5.1 | [Computer table](#51--computer-table) | `computer` rows: one cloud computer per user, desktops, tokens |
| 5.2 | [Computer program](#52--computer-program) | dial out, hello, answer requests, reconnect |
| 5.3 | [Hub](#53--hub) | the computers online now; request, stream, cancel |
| 5.4 | Cloud provider | Docker first, then E2B or Daytona; persistent disk; stop when idle, start on demand |
| 5.5 | Shell and files | `shell`, `read_file`, `write_file`, `edit_file`, `list_dir` |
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
    Cloud["E2B or Daytona (5.4)"]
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
| `MachineProvider` | what boots the cloud computer | Docker | E2B or Daytona (5.4), our own Firecracker machines |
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

**5.4 Cloud provider:** booting the cloud computer for real. `DockerProvider` first: our image with the computer program in it, started with a fresh token, stopped when idle with its disk kept, and started again on the next request. Then the cloud provider (E2B or Daytona), checked and chosen at that point.
