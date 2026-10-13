# Walkthrough: the uncommitted work (5.6 browser + E2B)

The code isn't in file order here. It follows **one message** from start to finish:

> **You:** open tryspar.dev and tell me what's there

Each chapter shows the real lines that are new, explains why they're that way, and ends with a few questions. Try to answer them before you open the answers. If you can't, that part isn't understood yet; reread it or ask me about it.

What's in this change, in one line each:

- **The browser (5.6):** every agent gets its own Chromium tabs on the cloud computer and a `browser` tool. Every action ends with a screenshot.
- **Shared sign-ins:** one cookie jar for all of a user's agents, stored encrypted on the server.
- **The `agent` Linux user:** the agent's commands and files run as a separate user, so it can't read the token or the cookies.
- **E2B:** cloud computers are now E2B sandboxes, built from our Dockerfile in E2B's cloud.
- **Removed:** `screen.ts` (the old placeholder, which was never built).

What I left out: `pnpm-lock.yaml` and `drizzle/meta/0008_snapshot.json` (generated files), plus the doc updates (ROADMAP, ARCHITECTURE, `phase-5-computers.md`). They say the same things in prose.

---

## Chapter 0: background you need first

**E2B.** A company that runs small cloud VMs ("sandboxes"). You give it a template (built from our Dockerfile), and it boots copies of it in a couple of seconds. The important part for O: **pause** keeps both the disk *and* the memory, and a paused sandbox costs nothing to compute. When it resumes, running programs carry on as if nothing happened. The free plan lets a sandbox run for at most 1 hour at a time, and then it pauses.

**Playwright and Chromium.** Playwright is a library that drives a real browser from Node: `page.goto(url)`, `page.mouse.click(x, y)`, `page.screenshot()`. One Chromium process can have several **contexts**. A context is like a separate browser profile: its own tabs, its own cookies, its own mouse. That's how each agent gets "its own browser" without starting several Chromiums.

**Cookies are sign-ins.** When you log into GitHub, GitHub gives the browser a cookie (`session=abc…`). Whoever holds that cookie *is* you on GitHub. So:
1. if every agent's browser gets the same cookies, signing in once signs in all of them;
2. cookies are as secret as passwords, so the agent itself must never be able to *read* them, only use them through the browser.

**Root vs `agent`.** On Linux every process runs as some user. Root can read everything; an ordinary user can't read root's files or root's process memory. So the computer program runs as root and holds the secrets (the token and the cookies). Everything the agent does (shell commands, file reads and writes) runs as the `agent` user. The browser lives *inside* the root program, so the agent can drive it but never peek at its cookies.

```
┌─────────────── cloud computer (E2B sandbox) ───────────────┐
│  computer program  (root)                                   │
│    holds: O_COMPUTER_TOKEN, the cookie jar (memory only)    │
│    runs: Chromium ── context "agent A" (tabs)               │
│                   └─ context "agent B" (tabs)               │
│                                                             │
│  bash -lc "ls"      (user: agent, clean env) ✗ can't read ↑ │
│  readFileSync(...)  (as agent)               ✗ can't read ↑ │
└─────────────────────────────────────────────────────────────┘
```

---

## Chapter 1: the model calls `browser`

The model sees a tool named `browser` with one `action` field plus a few optional ones. It sends:

```json
{ "action": "navigate", "url": "tryspar.dev" }
```

**Where:** [browser-tool.ts](packages/core/src/tools/browser-tool.ts). It's registered next to shell and files in [index.ts](packages/core/src/index.ts), but only when cloud computers are set up.

`run` does two things. First, [`actionFor`](packages/core/src/tools/browser-tool.ts:210) turns the model's loose arguments into one strict protocol action:

```ts
if (args.action === "navigate") {
  return { type: "navigate", url: required(args.url, "navigate needs a url.") }
}
...
if (args.action === "double_click") {
  return { type: "click", x, y, count: 2 }
}
```

The model's names (`double_click`, `right_click`, `scroll` with a `direction`) copy **Anthropic's computer-use tool**, because models already know those. The protocol underneath is smaller: everything that clicks becomes one `click` with a `count` or `button`. A missing field throws a sentence the model can act on ("navigate needs a url."), which comes back as `isError: true` so it can try again.

Then [`act`](packages/core/src/tools/browser-tool.ts:179) makes three calls to the computer:

```ts
await computer.request(context, "browser.open", { agent })        // make sure my browser exists
await computer.request(context, "browser.act", { agent, action })  // do the thing
await sleep(SETTLE_MS, context.signal)                             // let the page react (500 ms)
const shot = await computer.request(context, "browser.capture", { agent })
return {
  text: `${doneText(args)}\n${tabsText(shot)}`,
  image: { data: shot.png, mimeType: "image/png" },
}
```

**Every action ends with a screenshot.** The model never has to ask "what happened?", because the answer comes back with every call. `agent` is `context.agentId`, so each agent automatically gets its own browser.

### Images: new in tools

Before 5.6 a tool could only return text. [tool.ts:60](packages/core/src/tools/tool.ts:60) adds `image?: ToolImage`, and [pi-tools.ts:79](packages/core/src/runtime/pi-tools.ts:79) passes it to pi as an image part:

```ts
if (result.image !== undefined) {
  piResult.content.push({ type: "image", data: result.image.data, mimeType: result.image.mimeType })
}
```

When the result is *saved*, [`resultTextOf`](packages/core/src/runtime/pi-runtime.ts:301) keeps only the text parts. So the model sees the screenshot during this run, but screenshots never reach the database or later turns, which would bloat both very quickly.

<details><summary>Check yourself</summary>

1. *Why does `screenshot` map to `null` in `actionFor`, and what happens then in `act`?*
   It only looks, so there's nothing to `act`. `act` skips `browser.act` and the settle sleep, and goes straight to `browser.capture`.
2. *The model asked for `{ action: "click" }` with no coordinate. What does it get back?*
   `pointOf` throws "click needs a coordinate: [x, y].", `run` catches it, and the model gets `{ text: that, isError: true }`. No request reaches the computer.
3. *Why does the tool's description tell the model never to type passwords?*
   Passwords and 2FA codes are your job, either in a takeover (5.7) or through the filler (7.6). The model would otherwise see them, and they'd end up in chat history.
</details>

---

## Chapter 2: getting a computer (E2B)

`computer.request` is unchanged from 5.5: [`ensureRunning(userId)`](packages/core/src/computers/cloud-machines.ts) and then `hub.request(...)`. What's new is **what boots the machine**.

### Choosing the provider

[config.ts](apps/server/src/config.ts):

```ts
computerProvider: process.env.COMPUTER_PROVIDER ?? (process.env.E2B_API_KEY ? "e2b" : "none"),
```

Having a key turns E2B on. [core.ts:19](apps/server/src/core.ts:19) then refuses to start without a public `COMPUTER_SERVER_URL`:

```ts
if (!process.env.COMPUTER_SERVER_URL) {
  throw new Error("E2B sandboxes are on the internet: set COMPUTER_SERVER_URL to this server's public address ...")
}
```

**Why:** the sandbox is on the internet and **dials in** to your server. It can't reach `localhost` on your Mac, so in development you run a Cloudflare tunnel and point this at it. Failing loudly at startup beats a computer that silently never connects, which you'd otherwise only find out about after a 90-second timeout.

### The provider: five methods

[e2b.ts](packages/machines/src/e2b.ts) implements the same `MachineProvider` interface as Docker. This is swap point #2 working as designed: nothing else in O knows the provider changed.

| O says | E2B does |
|---|---|
| `create` | `Sandbox.create(template, { envs, timeoutMs: 1 h, lifecycle: { onTimeout: "pause" } })` |
| `start` | `Sandbox.connect(id)`, which resumes a paused sandbox |
| `stop` | `Sandbox.pause(id)`: disk *and* memory kept |
| `destroy` | `Sandbox.kill(id)` |
| `info` | `getInfo` → running / paused (= our "stopped") / not found (= "gone") |

The tricky part: **E2B doesn't run the image's `CMD`.** So after create and after start, the provider starts our program itself, as root ([e2b.ts:42](packages/machines/src/e2b.ts:42)):

```ts
export const LAUNCH_PROGRAM =
  "pgrep -f '^node /opt/o/computer.mjs' >/dev/null || " +
  "(setsid nohup node /opt/o/computer.mjs >>/var/log/o-computer.log 2>&1 </dev/null &)"
```

Read it as: "if it's already running, do nothing; otherwise start it detached, logging to a file".
- `pgrep -f '^node …'`: the `^` matters. The shell running this line also has `/opt/o/computer.mjs` in its own command line, and without the `^` it would find *itself* and never start the program.
- After a resume from pause, the program is **still running** (memory was kept), so this is a no-op and it simply reconnects.
- `setsid nohup … &`: a new session, so it outlives the E2B command that started it.

The token and server URL are passed as `envs` when the sandbox is **created**, so they belong to the sandbox and a resume needs nothing new.

`E2BApi` is a small interface over the SDK, so [e2b.test.ts](packages/machines/test/e2b.test.ts) checks every call without touching E2B. This is the same trick as `DockerRunner`.

### The template

[scripts/e2b-template.ts](apps/computer/scripts/e2b-template.ts) (`pnpm --filter @app/computer-program template`) builds our Dockerfile **in E2B's cloud**, so no Docker is needed locally. It removes the `CMD` line first, because E2B would run that once *during the build*, with no token.

[Dockerfile](apps/computer/image/Dockerfile) changes:
- Installs `playwright-core@1.63.0` and *its* Chromium (`--no-shell`: the full browser, not the stripped headless shell), plus fonts (CJK and emoji), so pages don't render as boxes.
- Chromium goes in root's default Playwright folder, because **E2B doesn't pass the Dockerfile's `ENV` on** (that was the bug from the last session).
- `USER agent` is **gone**: the program now runs as root on purpose (chapter 6).

[tsdown.config.ts](apps/computer/tsdown.config.ts): everything is bundled into one file *except* `playwright-core`, which has to match the Chromium installed next to it.

<details><summary>Check yourself</summary>

1. *Why does `start` run `LAUNCH_PROGRAM` even though the program usually survives a pause?*
   "Usually" isn't "always": a sandbox can come back without it (a crash, or something other than a clean pause). The `pgrep` makes the command safe to run twice, so the provider doesn't need to know which case it's in.
2. *`cloud-machines.ts` says "gone → create again; Docker's volumes bring the disk back". Is that still true on E2B?*
   **No.** On E2B, "gone" means the sandbox was deleted, and a new one starts with an empty disk. That comment is Docker-specific now (worth a follow-up fix).
3. *What would happen if you forgot to remove `CMD` in the template script?*
   E2B would try to run the program at build time without `O_SERVER_URL`/`O_COMPUTER_TOKEN`, and `main.ts` exits with an error. That's at best noise, at worst a failed build.
</details>

---

## Chapter 3: the computer says hello, and gets the cookies

The program boots: [apps/computer/src/main.ts](apps/computer/src/main.ts).

```ts
const cookies = new ServerCookies()

serveComputer({
  url, token, home: HOME,
  cookies,
  handlers: computerHandlers({ home: HOME, runAs: linuxUser("agent"), browser: { cookies } }),
  ...
```

These two lines are the whole design of 5.6:
- `runAs: linuxUser("agent")`: shell and files run as `agent`.
- `browser: { cookies }`: there is a browser, and its cookies are kept in `ServerCookies`.

[handlers/index.ts](packages/computer/src/handlers/index.ts) builds the list. The old `screen: boolean` is replaced by these two options. Your Mac (5.8) will pass `runAs: null, browser: null`.

### Capabilities come from handlers

[serve.ts `helloFor`](packages/computer/src/serve.ts:157):

```ts
if (handlers["browser.open"] !== undefined) {
  capabilities.push("browser")
}
```

The computer never *claims* a capability separately: it has a `browser.open` handler, so it says `"browser"`. The two can't disagree.

### The protocol: two additions

[protocol/computer.ts](packages/protocol/src/computer.ts):

```
server → computer   welcome   { computerId, name, cookies? }
computer → server   cookies   { cookies: […] }     (the jar changed: keep it)
```

Plus the `browser.*` methods (`open`, `act`, `capture`, `view`) replacing `screen.*`, and the shapes `BrowserState`, `BrowserTab`, `BrowserCookie` and `BrowserAction`.

### The server's side

[computer-socket.ts:139](apps/server/src/computer-socket.ts:139), on hello:

```ts
hasBrowser = message.capabilities.includes("browser")

const welcome: ComputerWelcome = { type: "welcome", computerId: identity.computerId, name }
if (hasBrowser) {
  welcome.cookies = core.browserCookies.load(identity.userId)
}
ws.send(JSON.stringify(welcome))
```

And afterwards, at [line 113](apps/server/src/computer-socket.ts:113):

```ts
if (message.type === "cookies") {
  if (hasBrowser && Array.isArray(message.cookies)) {
    core.browserCookies.save(identity.userId, message.cookies)
  }
  return
}
```

`cookies` messages are handled **here**, not passed to the hub, because they aren't a reply to any request. And a computer that didn't say it has a browser (your Mac) can neither receive the jar nor overwrite it. The server test ["keeps cookies from a computer that didn't say it has a browser out"](apps/server/test/computers.test.ts) proves exactly that.

### Encrypted at rest

[browser-cookies.ts](packages/core/src/computers/browser-cookies.ts) stores **one row per user**: the whole jar as JSON, encrypted with the vault's `Cipher`, replaced on every save.

```ts
save(userId: string, cookies: BrowserCookie[]): void {
  const kept = cookies.slice(-MAX_COOKIES)
  const encrypted = this.cipher.encrypt(JSON.stringify(kept))
  this.db.insert(table).values({ userId, cookies: encrypted, updatedAt: new Date() })
    .onConflictDoUpdate({ target: table.userId, set: { cookies: encrypted, updatedAt: new Date() } })
    .run()
}
```

The table is in [schema/computers.ts](packages/db/src/schema/computers.ts) and the migration is [0008_browser_cookies.sql](packages/db/drizzle/0008_browser_cookies.sql). `onDelete: "cascade"` means deleting a user deletes their sign-ins.

### The computer's side: `ServerCookies`

[server-cookies.ts](packages/computer/src/server-cookies.ts) is a small class with one clever bit: **`load()` returns a promise that resolves when the first welcome arrives.**

```ts
received(cookies: BrowserCookie[]): void {
  if (!this.loaded) {
    this.loaded = true
    this.resolveSaved(cookies)   // first welcome: the browser can start now
    return
  }
  // Reconnected: ours is newer than the server's.
  if (this.latest !== null) {
    this.sendToServer?.(this.latest)
  }
}
```

So if a tool call somehow arrived before the welcome, the browser would *wait* for the jar instead of starting signed out. On reconnect it does the opposite: the computer's copy wins, because a save may have been lost while the line was down.

<details><summary>Check yourself</summary>

1. *Why is the whole jar sent every time, not just what changed?*
   It's simpler and can't drift: the server just replaces its row. A jar is a few hundred cookies, which is small. The *diff* logic lives only on the computer, where several browsers need it (chapter 5).
2. *On reconnect, why does the computer ignore the cookies in the second welcome?*
   Its in-memory jar is at least as new. The server's copy can only be *older* (a save might have been lost while disconnected), so it sends its own back.
3. *Who can read the cookies in plain text?* The server process (it has the key) and the root program on the computer. Not the database file, not backups, not the agent, and not the model.
</details>

---

## Chapter 4: the browser opens and acts

The request `browser.act { agent, action: { type: "navigate", url: "tryspar.dev" } }` reaches [handlers/browser.ts](packages/computer/src/handlers/browser.ts).

### One Chromium, started once

```ts
async function browserNow(): Promise<Browser> {
  if (browser !== null) return browser
  if (starting === null) starting = startBrowser()
  try { browser = await starting } finally { starting = null }
  browser.on("disconnected", () => { browser = null; agents.clear() })
  return browser
}
```

`starting` is the **shared-promise** trick (`cloud-machines.ts` uses it too): two requests at the same moment both await the *same* start, so only one Chromium launches. If Chromium crashes, everything resets and the next request starts it fresh.

`startBrowser` first loads the jar (waiting for welcome, as in chapter 3), then launches with `--no-sandbox`. Chromium's own sandbox can't start as root in a container, and the VM is the real wall anyway.

### One context per agent

[`browserFor(agent)`](packages/computer/src/handlers/browser.ts:121) creates a context with a 1280×800 viewport and a **normal Chrome user agent**. [`userAgentFor`](packages/computer/src/handlers/browser.ts:366) hides "HeadlessChrome", which some sites block. Then it signs the context in:

```ts
await cookieLock.runExclusive(async () => {
  if (jar.length > 0) {
    await context.addCookies(jar)
  }
  opened.seen = jar
})
```

`seen` is "the cookies this browser had when we last looked". It's the starting point for spotting changes later.

`context.on("page", …)` catches tabs opened **by the site** too (a `target="_blank"` link), adds them to the agent's tabs, and makes them current. Otherwise the agent would be looking at the old tab while the page it clicked opened somewhere it can't see.

### Doing the action

[`perform`](packages/computer/src/handlers/browser.ts:251) is a plain if/else over the action types, each one a Playwright call. Some details:
- [`addressOf`](packages/computer/src/handlers/browser.ts:372): `tryspar.dev` → `https://tryspar.dev`, because models often leave out the scheme.
- `navigation()` turns Playwright's long errors into one line: "Couldn't load the page: net::ERR_NAME_NOT_RESOLVED".
- `close_tab` never leaves an agent with zero tabs.
- `scroll`: one wheel click ≈ 100 px.
- [`keysFor`](packages/computer/src/handlers/browser.ts:384): "ctrl+a" → "Control+a", "return" → "Enter" (people's names → Playwright's).

`browser.capture` takes the PNG of the current tab and returns it with the tab list. Back in chapter 1, that becomes the model's image and text.

Idle agents' contexts are closed after 10 minutes, with their cookies shared first. The timer is `unref()`'d so it never keeps the process alive by itself.

<details><summary>Check yourself</summary>

1. *Why one Chromium with many contexts, instead of one Chromium per agent?*
   Memory: a Chromium is hundreds of MB, while a context is cheap. Contexts are still fully separate (tabs, mouse, storage), which is what "its own browser" needs.
2. *Two chats with the **same** agent call `browser.open` at the same moment, and it has no context yet. How many contexts get made?*
   Look at `browserFor`: it checks `agents.get(agent)`, then `await`s `newContext()` and `addCookies` before `agents.set(...)`. Both calls can pass the check before either sets it, so you get **two**, and the first one is orphaned (never closed). It's a real but rare race, since one agent's tool calls in one run are sequential. The fix is the same shared-promise trick as `starting`.
3. *Why does `browser.capture` call `shareCookies` before the screenshot?* Pages set cookies while they load, after the action has returned. Capture is the last look in every tool call, so it catches those.
</details>

---

## Chapter 5: a sign-in spreads to every agent

Say agent A signs into GitHub (you typed the password during a takeover). Now agent B should be signed in too. This happens after **every** `act` and `capture`, in [`shareCookies`](packages/computer/src/handlers/browser.ts:153):

```ts
await cookieLock.runExclusive(async () => {
  const now = unexpired(toBrowserCookies(await mine.context.cookies()))
  const changes = changesBetween(mine.seen, now)   // what did A's cookies do since we last looked?
  mine.seen = now
  if (!hasChanges(changes)) return

  jar = applyChanges(jar, changes)                 // 1. the jar catches up
  for (const other of agents.values()) {           // 2. every other browser catches up
    if (other === mine) continue
    await other.context.addCookies(changes.set)
    for (const cookie of changes.removed) await other.context.clearCookies({ name, domain, path })
    other.seen = applyChanges(other.seen, changes)
  }
  options.cookies.save(jar)                        // 3. the server catches up (chapter 3)
})
```

The diffing is in [cookie-jar.ts](packages/computer/src/cookie-jar.ts): pure functions over plain lists, with no browser, so they're easy to test ([cookie-jar.test.ts](packages/computer/test/cookie-jar.test.ts)).

- A cookie's identity is **name + domain + path** (`cookieKey`). Same key with a different value = **changed** (still signed in, token refreshed). A key that's missing now = **removed** (signed out).
- So sign in, stay signed in and sign out all spread through the same two lists: `set` and `removed`.

**Why `other.seen` is updated too:** we just *pushed* these changes into B. Without updating `seen`, B's next `shareCookies` would see them as B's own changes and send them around again. Harmless, but wasteful and confusing.

**Why the mutex (`async-mutex`):** each step awaits the browser. Without the lock, A's sync and B's sync could interleave: both read the jar, both write it, and one change is lost. One sync at a time means no change is missed.

<details><summary>Check yourself</summary>

1. *Agent A signs out of GitHub. Trace what happens.*
   A's next `shareCookies`: the GitHub cookie is in `seen` but not in `now`, so it goes into `removed`. The jar drops it, `clearCookies` runs on B, C and so on, the server row is replaced, and every agent is signed out.
2. *Why compare against `seen` and not against `jar`?*
   `jar` is everyone's cookies. B's cookie list can differ from the jar for legitimate reasons (B's context was just created, or a push to it failed). `seen` is exactly "what *this* browser had", so the diff shows only what *this* browser did.
3. *What does `unexpired` protect against?* Dead cookies piling up in the jar and the database forever. Session cookies (`expires: -1`) are kept.
</details>

---

## Chapter 6: keeping the agent out of the secrets

Everything above is only safe if the agent can't read the program's memory, the token or the jar. That's [run-as.ts](packages/computer/src/run-as.ts).

### Shell: a different user, a clean environment

[shell.ts](packages/computer/src/handlers/shell.ts):

```ts
const child = spawn(shellPath(runAs), ["-lc", params.command], {
  cwd: ..., stdio: [...], detached: true,
  ...asThatUser(runAs),          // { uid, gid, env: agentEnv(runAs) }
})
```

- `uid`/`gid`: the command *is* the `agent` user. It can't read root's files or `/proc/<program>/environ`.
- `env: agentEnv(...)`: a **fresh** environment with only `HOME`, `USER`, `PATH` and so on. Without it, the child would inherit the program's `process.env`, **including `O_COMPUTER_TOKEN`**. This line is the one that really matters.

### Files: switch user, do the work, switch back

Files are done *inside* the program (not by spawning), so the program itself has to briefly become `agent`:

```ts
export function asUser<T>(user: LinuxUser | null, work: () => T): T {
  if (user === null) return work()
  const ids = processIds()
  ids.setgroups([user.gid])
  ids.setegid(user.gid)
  ids.seteuid(user.uid)          // groups first, user last: only root may change groups
  try {
    return work()
  } finally {
    ids.seteuid(0)               // back to root, user first
    ids.setegid(0)
    ids.setgroups([0])
  }
}
```

**Why [files.ts](packages/computer/src/handlers/files.ts) switched from `fs/promises` to sync calls.** The *effective* user belongs to the whole process. If `work` awaited something, then during that await the event loop could run *other* code (the browser, the cookie sync) while the process is still `agent`. Sync calls can't be interrupted, so nothing else runs while we're someone else. The comment calls this out, and the 1 MB / 1000-entry caps keep each call quick.

`files.ts` also got a small refactor along the way: `editText` and `listFolder` moved out as plain functions so they can sit inside one `asUser(...)`.

[run-as.test.ts](packages/computer/test/run-as.test.ts) tests the `/etc/passwd` parsing and the clean env. The real uid switching needs Linux as root, which is why it was tried for real on the sandbox.

<details><summary>Check yourself</summary>

1. *If you deleted `env: agentEnv(runAs)` but kept `uid`/`gid`, could the agent get the token?*
   **Yes:** `echo $O_COMPUTER_TOKEN`. The environment is copied at spawn, so the user switch doesn't help. Both are needed.
2. *Why can't `asUser` take an `async` function?* While it awaits, other handlers run with the process still set to `agent`. The browser might fail on root-only files, or worse, a later switch back could interleave with another switch. Sync work makes the window atomic.
3. *Why does the shell for `agent` always use `/bin/bash`, not `$SHELL`?* `$SHELL` is the *program's* (root's) setting. `agent`'s shell is fixed and known.
</details>

---

## Chapter 7: the small stuff

- **`localhost` → `127.0.0.1`** in [desktop main.ts](apps/desktop/src/main.ts) and [web vite.config.ts](apps/web/vite.config.ts). The server listens only on IPv4. macOS tries `localhost` as IPv6 `::1` first, where another dev server on port 3000 was answering instead. This caused a real bug last session.
- **`screen.ts` deleted.** It was a placeholder (`throw "not built yet: 5.6"`) for the old plan: an X display + VNC + xdotool per agent. A browser context per agent replaced all of that. It's lighter, Playwright gives screenshots and input directly, and Chrome's screencast will give the live view in 5.7.
- **`.env.example`**: E2B settings and the tunnel address.
- **Tests added:** `browser.test.ts` (key names, addresses, user agent), `cookie-jar.test.ts`, `server-cookies.test.ts`, `run-as.test.ts`, `browser-cookies.test.ts` (encrypted round trip), `browser-tool.test.ts` (`actionFor`, the tab list), `e2b.test.ts`, plus two server tests for cookies over the real socket. `computer-tools.test.ts` only changed `screen: false` → `runAs: null, browser: null`.

### Things I noticed while writing this (not fixed)

1. **Race in `browserFor`** (chapter 4, question 2): two simultaneous opens for one agent make two contexts.
2. **`cloud-machines.ts` comment** says a gone machine gets its disk back from Docker volumes, which is not true on E2B.
3. **ROADMAP row 5.4** still says Daytona was chosen, but the code now uses E2B.

---

## Reading order for the real files

Read them in this order. Each one only uses things from the files before it.

1. [packages/protocol/src/computer.ts](packages/protocol/src/computer.ts): the vocabulary (`browser.*`, `BrowserCookie`, welcome + cookies)
2. [packages/computer/src/cookie-jar.ts](packages/computer/src/cookie-jar.ts): pure diffing, the easiest file
3. [packages/computer/src/server-cookies.ts](packages/computer/src/server-cookies.ts): the jar on the computer
4. [packages/computer/src/run-as.ts](packages/computer/src/run-as.ts), then the diffs of [shell.ts](packages/computer/src/handlers/shell.ts) and [files.ts](packages/computer/src/handlers/files.ts)
5. [packages/computer/src/handlers/browser.ts](packages/computer/src/handlers/browser.ts): the big one, which uses 2–3
6. [handlers/index.ts](packages/computer/src/handlers/index.ts) → [serve.ts](packages/computer/src/serve.ts) → [apps/computer/src/main.ts](apps/computer/src/main.ts): how it's wired
7. [packages/core/src/computers/browser-cookies.ts](packages/core/src/computers/browser-cookies.ts) → [apps/server/src/computer-socket.ts](apps/server/src/computer-socket.ts): the server's half
8. [tool.ts](packages/core/src/tools/tool.ts) + [pi-tools.ts](packages/core/src/runtime/pi-tools.ts) → [browser-tool.ts](packages/core/src/tools/browser-tool.ts): what the model sees
9. [packages/machines/src/e2b.ts](packages/machines/src/e2b.ts) → [apps/server/src/config.ts](apps/server/src/config.ts) / [core.ts](apps/server/src/core.ts) → [Dockerfile](apps/computer/image/Dockerfile) → [e2b-template.ts](apps/computer/scripts/e2b-template.ts): where it runs
10. Tests last, as proof: [cookie-jar.test.ts](packages/computer/test/cookie-jar.test.ts), [computers.test.ts](apps/server/test/computers.test.ts)
