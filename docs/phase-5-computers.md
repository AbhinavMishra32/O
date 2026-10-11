# Phase 5 — Computers

**Status:** in progress · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-5--computers)

After this phase your agents have a real computer to work on. Each user gets a **cloud computer** that keeps working with the laptop closed, and, when they allow it, their **Mac**. Agents run commands, edit files and use a browser on a screen of their own. You can watch live and take over.

| # | Substep | What |
|---|---|---|
| 5.0 | [Skeleton](#50--skeleton) | the computer protocol, `MachineProvider`, the computer program: every type in its file |
| 5.1 | Computer table | `computer` rows: one cloud computer per user, desktops, tokens |
| 5.2 | Computer program | dial out, hello, answer requests, reconnect |
| 5.3 | Hub | the computers online now; request, stream, cancel |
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
