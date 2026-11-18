# Phase 1 — Foundation

**Status:** ✅ done · **Roadmap:** [ROADMAP.md](../ROADMAP.md#phase-1--foundation)

After this phase, **anyone** can create an account, sign in from the desktop or web app, connect AI providers with an API key or a ChatGPT / Claude / Copilot subscription, and pick a default model. Each account is completely separate from the others.

Nothing here is "the agent" yet. This phase is the ground everything else stands on: accounts, a server, a database, a safe place for secrets, access to models, and an app to drive it all.

Each substep below has the same four parts: **what it does**, **how it works** (step by step, with file links), **how it fits** (what uses it later), and **what's next**.

| # | Substep | One line |
|---|---|---|
| 1.1 | [Monorepo](#11--monorepo) | one repo, many packages, one-way dependencies |
| 1.2 | [Database](#12--database) | Postgres + Drizzle tables + migrations |
| 1.3 | [Accounts](#13--accounts) | sign up, sign in, bearer tokens, users kept apart |
| 1.4 | [Server](#14--server) | how a request travels through the HTTP API |
| 1.5 | [Vault & API keys](#15--vault--api-keys) | encrypting keys, and handing them to pi safely |
| 1.6 | [Models](#16--models) | pi's provider catalog, your models, default model |
| 1.7 | [Subscriptions](#17--subscriptions) | OAuth sign-in turned into something an app can poll |
| 1.8 | [Apps](#18--apps) | one React UI inside Electron and inside a browser |

At the end: [Glossary](#glossary) · [Try it yourself](#try-it-yourself).

---

## The big picture first

When you run `pnpm dev`, **three programs** start:

```
┌──────────────────────┐        HTTP (JSON)        ┌──────────────────────────────┐
│  Electron app        │ ───────────────────────▶ │  Server  (Node, :3000)       │
│  (the window)        │ ◀─────────────────────── │  the control plane           │
│                      │                           │                              │
│  shows the UI from   │                           │  every user's accounts, keys │
│  packages/client     │                           │  settings (and soon agents)  │
└──────────▲───────────┘                           │            │                 │
           │ loads the UI from                     │            ▼                 │
┌──────────┴───────────┐                           │  ~/.o/postgres  (Postgres)   │
│  Vite dev server     │                           └──────────────────────────────┘
│  (:5174), dev only   │
└──────────────────────┘
```

- **The server is the control plane.** There is exactly one, and it serves *everyone*. In development it runs on your Mac; later it runs in the cloud. It owns the database, the secrets and (soon) all agents. It has no UI.
- **The app is just a window.** It talks to the server over HTTP, like any website talks to its backend. Your friend's app talks to the same server and sees only their own stuff.
- **Vite** only exists in development: it hands the UI code to the window and reloads it when you edit a file.

**Why split it?** Because the server will run in the cloud while apps run on laptops and phones. If the UI touched the database directly, none of that would be possible. **The UI only ever talks HTTP.**

---

## 1.1 — Monorepo

### What it does
Puts every part of O in one repository, as separate **packages** that import each other by name (`import { createCore } from "@app/core"`).

### How it works

```
apps/server      the HTTP server             thin: checks who you are, then calls core
apps/desktop     Electron wrapper            around packages/client
apps/web         browser wrapper             around packages/client
packages/core    the actual logic            vault, models, logins, settings (no HTTP!)
packages/db      tables + database file
packages/client  the whole UI (React)        shared by desktop and web
packages/brand   the product name            "O" is a code name, change it here only
```

The tools that hold it together:

| File | Tool | Job |
|---|---|---|
| [`pnpm-workspace.yaml`](../pnpm-workspace.yaml) | **pnpm** | "everything in `apps/*` and `packages/*` is a package". `workspace:*` in a `package.json` means "use the local copy". |
| [`turbo.json`](../turbo.json) | **Turborepo** | runs a script (`dev`, `test`, `typecheck`) in every package at once, in dependency order, caching results. |
| [`tsconfig.base.json`](../tsconfig.base.json) | **TypeScript 7** | strict type checking. Each package's `tsconfig.json` extends it. |
| [`biome.json`](../biome.json) | **Biome** | lint + format in one fast tool (instead of ESLint + Prettier). |
| per-package `test/` | **Vitest** | tests. |

**Node 26 runs `.ts` files directly**: it strips the types and runs what's left. That's why the server has no build step (`node --watch src/index.ts`).

### The one rule: dependencies point one way

```
desktop ─┐
         ├─▶ client ─▶ (HTTP) ─▶ server ─▶ core ─▶ db
web ─────┘                                  └──▶ pi-ai
```
`core` doesn't know HTTP exists, and `db` doesn't know `core` exists. That's what lets you understand each piece on its own, and lets `core` be reused by anything later (a CLI, a worker, tests).

### How the code is written
Every file starts with a comment saying what it's for. Code is written one step per line, with full names. The full rules are in [ROADMAP.md](../ROADMAP.md#how-the-code-is-written).

Things that hold state are **classes**: `Cipher`, `UserCredentialStore`, `ModelsService`, `LoginService`, `SettingsService` in core, and `ApiClient` in the UI. A class makes it obvious *what it remembers* (its fields, like `this.db` or `this.flows`) and *what it can do* (its methods). Nothing is hidden in closures.

```ts
export class SettingsService {
  private db: DB                       // what it remembers

  constructor(db: DB) {
    this.db = db
  }

  get(userId: string): UserSettings {  // what it can do
    ...
  }
}
```

### How it fits
Every later phase adds packages to this same structure: `protocol` and `runtime` in Phase 3, `tools` in Phase 4, `providers` and `apps/computer` in Phase 5.

### What's next
A place to store data → **1.2 Database**.

---

## 1.2 — Database

### What it does
Stores everything (users, sessions, encrypted keys, settings) in **one Postgres database**. By default it runs inside the server and keeps its files in `~/.o/postgres`; set `DATABASE_URL` to use a Postgres server. (It was a SQLite file until [3.7](phase-3-chat.md#37--keeps-going).)

### How it works

**Postgres** is the SQL database most servers use. **PGlite** is Postgres compiled to WebAssembly, so it runs inside our process with nothing to install. Both speak the same SQL, so the code doesn't care which one it has. **Drizzle** lets us describe tables in TypeScript and write typed queries.

Tables are defined in [`packages/db/src/schema/`](../packages/db/src/schema):
- [`auth.ts`](../packages/db/src/schema/auth.ts): what Better Auth needs (`user`, `session`, `account` where password hashes live, `verification`, `passkey`).
- [`app.ts`](../packages/db/src/schema/app.ts): ours.
  - `provider_credential`: one row per **(user, provider)**. `secret` is encrypted (1.5), `hint` is display text like `…a1b2`.
  - `user_settings`: one row per user, holding their default model.

Notice that **both of our tables start with `userId`** and reference `user.id` with `onDelete: "cascade"`. Delete a user and their rows go too. That's the multi-user rule at the database level.

[`openDb({ url, dataDir })`](../packages/db/src/client.ts) runs at server start:
1. With a `url`, connects to that server. Without one, claims the data folder (a second server on it refuses to start) and opens Postgres there.
2. **Migrations:** SQL files in [`packages/db/drizzle/`](../packages/db/drizzle) that create or change tables. Drizzle records which ones have run, so each runs exactly once. Change the schema → run drizzle-kit → a new numbered SQL file appears.

### How it fits
Every phase adds tables here: `agents` (Phase 2), `chats` + `events` + `inbox_items` (3), `computers` (5), `approvals` (7), `routines` (8). They all carry `userId`.

### What's next
Tables exist, so now we need people in them → **1.3 Accounts**.

---

## 1.3 — Accounts

### What it does
Anyone can create an account and sign in. After that, every request proves who it's from with a **bearer token**, and every user only ever sees their own data.

### How it works: creating an account

You press **Create account** on [`Login.tsx`](../packages/client/src/screens/Login.tsx):

```
Login.tsx
  client.auth.signUp.email({ name, email, password })
      │  POST /api/auth/sign-up/email
      ▼
server app.ts  →  /api/auth/*  →  Better Auth (auth.ts)
  1. email already used? → error
  2. hash the password with scrypt → never store the real password
  3. INSERT user     (id, name, email)
     INSERT account  (userId, password hash)
     INSERT session  (userId, random token, expires in 7 days)
  4. response header:  set-auth-token: <token>
      ▼
client.ts  onSuccess: reads the header → tokens.set(token)
      ▼
desktop: kept encrypted by the OS keychain (see 1.8)
web:     localStorage
      ▼
Login.tsx → invalidateQueries() → Gate asks "who am I?" again → signed in → the app
```

Signing in is the same, except Better Auth *checks* the hash instead of creating one. Wrong password → "Invalid email or password". It never says which part was wrong, so nobody can probe which emails have accounts.

### The ideas in there

**Password hashing.** `scrypt` is a deliberately *slow* one-way function. To check a login, hash what was typed and compare. If the database leaks, attackers get hashes, which are very expensive to reverse. Each hash includes a random *salt*, so two people with the same password get different hashes.

**Sessions and tokens.** A session is a database row: "token X belongs to user Y until date Z". Whoever presents the token *is* that user. Think of a hotel key card: the front desk checks your ID once, then the card opens your door until checkout. Signing out deletes the row, so the card stops working.

**Why bearer tokens, not cookies?** Cookies are tied to one website. Our clients are a desktop app, a browser, and later a phone. A **bearer token** is just a header the client sends itself (`Authorization: Bearer <token>`), so it works everywhere. Better Auth's `bearer()` plugin turns it on.

**Keeping users apart.** Accounts are only useful if they're walls, not labels. Here's how the walls are built:
1. The server works out *who* you are from your token (1.4, `requireUser`), never from anything you send in the body.
2. Every core function takes `userId` first, and every query filters by it.
3. Asking for something that isn't yours answers **404 Not Found**, not "403 Forbidden", so you can't even learn that it exists.

[`apps/server/test/api.test.ts`](../apps/server/test/api.test.ts) proves this. Alice saves a key; Bob sees no keys and no models. Carol starts a sign-in; Dave asking for it gets a 404.

### How it fits
`userId` is the spine of the whole system. Agents (Phase 2) belong to a user, chats and events stream only to their owner (3), computers serve only their owner's agents (5), and agents can only message teammates with the same owner (6).

### What's next
Requests arrive with a token. What does the server do with them? → **1.4 Server**.

---

## 1.4 — Server

### What it does
Receives HTTP requests, checks who sent them and what they sent, calls core, and answers in JSON. It is **thin on purpose**: no business logic lives here.

### How it works: the files

```
apps/server/src/
├── index.ts              start listening on 127.0.0.1:3000
├── config.ts             every setting, with defaults (no .env needed)
├── core.ts               the one instance of the brain (packages/core)
├── auth.ts               Better Auth setup (1.3)
├── app.ts                assembles the API, in order ↓
├── http/
│   ├── types.ts          AppEnv: routes can read c.get("userId")
│   ├── require-user.ts   token → session → userId, or 401
│   ├── validate.ts       jsonBody(schema): check the body, or 400
│   └── errors.ts         thrown errors → JSON 400 / 404 / 500
└── routes/
    ├── providers.ts      API keys (1.5)
    ├── models.ts         your models (1.6)
    ├── settings.ts       default model (1.6)
    └── logins.ts         subscription sign-in (1.7)
```

**Boot order.** `index.ts` imports `app.ts` → `auth.ts` + `core.ts` → `config.ts`. So:
1. [`config.ts`](../apps/server/src/config.ts) reads `.env` (optional) and picks the data folder (`~/.o`). The server needs two secrets, one to encrypt keys (1.5) and one to sign sessions. If they're not set, it generates random ones **once** and saves them to `~/.o/secrets.json`, readable only by you. ⚠️ Lose that file and saved keys can't be decrypted. Back it up together with the database.
2. [`core.ts`](../apps/server/src/core.ts) → `createCore()` opens the database (1.2) and builds the services.
3. [`auth.ts`](../apps/server/src/auth.ts) sets up Better Auth.
4. [`app.ts`](../apps/server/src/app.ts) wires the routes.
5. [`index.ts`](../apps/server/src/index.ts) listens on **127.0.0.1**, meaning only this computer can connect. Exposing it is a deliberate choice for Phase 9.

### How it works: one request, top to bottom

Say the Providers screen asks for your saved keys:

```
GET /api/providers        Authorization: Bearer abc123

app.ts
 1. cors()          Is the calling app's origin allowed?        (explained below)
 2. public routes   /api/health, /api/auth/*  → answered here, nothing below runs
 3. requireUser     token abc123 → Better Auth → session → user "u_42"
                    no session?  → 401 { error: "Not signed in" }  STOP
                    c.set("userId", "u_42")
 4. app.route("/api/providers", providerRoutes)
       routes/providers.ts   GET "/"
         core.models.saved("u_42")      ← only u_42's rows
         → 200 { providers: [...], saved: [...] }
```

**Hono** runs middleware and routes **in the order they're registered**. Because `requireUser` comes after the public routes, everything below it is protected automatically, and every route can trust `c.get("userId")`.

**Validation** ([`validate.ts`](../apps/server/src/http/validate.ts)). Routes that take a body declare its shape with **Zod**:
```ts
const saveKeyBody = z.object({ key: z.string().trim().min(1, "API key is required") })

providerRoutes.put("/:provider/key", jsonBody(saveKeyBody), async (c) => {
  const { key } = c.req.valid("json")   // typed and already checked
  ...
})
```
A bad body never reaches the route; the client gets `400 { error: "API key is required" }`. Never trust what comes over the network, even from your own app.

**Errors** ([`errors.ts`](../apps/server/src/http/errors.ts)). Core throws two kinds of "your fault" errors, defined in [`core/src/errors.ts`](../packages/core/src/errors.ts):
- `InvalidRequestError` → 400, e.g. "Unknown provider: nope".
- `NotFoundError` → 404, e.g. a sign-in that isn't yours.

Anything else is a bug: the server logs it and answers `500 "Something went wrong"`, without leaking details. So routes stay short, with no try/catch, and core decides *what* went wrong while the server decides *how to say it over HTTP*.

**CORS.** Browsers have a rule: a page from origin A can't read responses from origin B unless B allows it. (An origin is protocol + host + port; `http://localhost:5174` and `http://localhost:3000` are different origins.) The desktop app's UI calls the server from another origin, so the server lists the allowed ones (`clientOrigins` in config). A random website you visit can't use your session to call the API.

**Tests.** [`test/api.test.ts`](../apps/server/test/api.test.ts) runs the real app (real auth, a real Postgres, in memory) with `app.request(...)`, without starting a network server. It's fast enough to run on every change.

### How it fits
Every phase adds route files here (`routes/agents.ts` in Phase 2, `routes/chats.ts` with SSE streaming in 3, a WebSocket for computers in 5), always the same pattern: validate, call core with `userId`, return JSON.

### What's next
The first real route stores API keys, which need protecting → **1.5 Vault & API keys**.

---

## 1.5 — Vault & API keys

### What it does
Saves your provider API keys **encrypted**, and gives them to pi (the model library) only for your own requests.

### How it works: saving a key

You paste `sk-ant-…` into the key dialog and press **Save**:

```
ApiKeyDialog.tsx   client.saveKey("anthropic", "sk-ant-…")
  → PUT /api/providers/anthropic/key   { key }             (server routes/providers.ts)
  → core.models.saveApiKey(userId, "anthropic", key)        (core models/service.ts)
       checks the provider exists and the key isn't empty
  → this user's UserCredentialStore.modify("anthropic", …)  (core vault/credential-store.ts)
  → cipher.encrypt(the credential as JSON)                  (core vault/cipher.ts)
  → INSERT or UPDATE provider_credential
        user_id = u_42, provider = anthropic, kind = apiKey
        secret  = "v1.Qm9…"   ← ciphertext only
        hint    = "…a1b2"     ← all the UI ever gets back
```

### How the encryption works ([`cipher.ts`](../packages/core/src/vault/cipher.ts))

**AES-256-GCM** is the standard choice. Three ingredients:

| Piece | What | Here |
|---|---|---|
| **Key** | 32 secret bytes. Whoever has it can decrypt. | `sha256(SECRET_KEY)` from `secrets.json` |
| **IV** | 12 random bytes, **new for every encryption** | `randomBytes(12)` |
| **Auth tag** | 16 bytes produced by encrypting: a tamper seal | `cipher.getAuthTag()` |

The `Cipher` class reads top to bottom like the recipe: make a random IV, encrypt, take the tag, join the four parts with dots. `decrypt` does the reverse: split, check the version, set the tag, decrypt. If the tag doesn't match, `decipher.final()` throws.

Stored as `v1.<iv>.<tag>.<data>`:
- **`v1`** lets us change the scheme later and still read old rows.
- **A new IV every time** means the same key encrypted twice looks different, so nobody can tell that two rows hold the same secret.
- **The tag** means changing even one bit makes `decrypt` throw instead of returning garbage. GCM *authenticates* as well as hides.

### How it works: the bridge to pi ([`credential-store.ts`](../packages/core/src/vault/credential-store.ts))

pi needs to *read* keys when it calls a model, but it knows nothing about our database. Instead it defines an **interface**, a list of functions it expects:

```ts
interface CredentialStore {
  read(providerId)          // "give me anthropic's credential"
  list()                    // "which providers have one?"
  modify(providerId, fn)    // "read it, let me change it, save the result"
  delete(providerId)
}
```

The class `UserCredentialStore implements CredentialStore` does exactly that, on the database + the cipher. pi talks to the interface; we decide what's behind it. This is the same trick that will make the agent runtime swappable in Phase 3.

```ts
async read(providerId) {
  const row = this.findRow(providerId)       // this user's row for that provider
  if (!row) {
    return undefined
  }
  const json = this.cipher.decrypt(row.secret)
  const credential: Credential = JSON.parse(json)
  return credential
}
```

Three details:
- **One store per user.** `new UserCredentialStore(db, cipher, userId)` remembers the user, and every query has `WHERE user_id = ?`. When pi asks for "anthropic", it can only get *this user's* key. This is the multi-user wall for secrets. `ModelsService` creates one store per user and reuses it, so everything for that user goes through the same store.
- **`modify` runs one change at a time per provider.** Subscription tokens expire and get *refreshed* (1.7). If two requests refreshed at once, one would save a token the provider had already replaced, and the user would be logged out. So each provider gets a **lock** (a `Mutex` from the small `async-mutex` library): `lock.runExclusive(…)` waits until any earlier change has finished.
- **`modify`'s change returning `undefined` means "leave it as it is"**, not "delete". pi relies on this during refresh.

### How it fits
Phase 3's runtime uses these keys for every model call. Phase 10's "vault for logins" stores website passwords the same way. Computers (Phase 5) **never** receive keys: they stay on the server.

### What's next
Keys are saved, so which models can you use? → **1.6 Models**.

---

## 1.6 — Models

### What it does
Knows every AI provider and model, works out which ones *you* can use (based on your keys and subscriptions), and remembers your default.

### How it works

**pi-ai** (`@earendil-works/pi-ai`) is the library that knows about LLM providers:
- **42 providers** (Anthropic, OpenAI, Google, …) and all their models;
- how to call each (they all have different APIs);
- how to log in to each (API key or OAuth).

Two files in core:
- [`models/catalog.ts`](../packages/core/src/models/catalog.ts) builds the provider list once at startup. It goes through pi's providers, skips ones a user can't connect from the app, and sorts the popular ones first (`compareProviders`, `featuredRank`).
- [`models/service.ts`](../packages/core/src/models/service.ts) is the `ModelsService` class. Its key method:

```ts
forUser(userId: string): MutableModels {
  let models = this.piModels.get(userId)
  if (!models) {
    models = builtinModels({
      credentials: this.credentialStoreFor(userId),   // 1.5
      authContext: noMachineCredentials,
    })
    this.piModels.set(userId, models)
  }
  return models
}
```
Each user gets their own pi `Models` object, wired to their own credential store, built the first time it's needed and then kept.

**`noMachineCredentials` is an important safety detail.** By default pi also looks in environment variables (`ANTHROPIC_API_KEY`) and config files on the machine. That's handy for a CLI, but wrong for a server: every user would silently be using the *server's* keys. `noMachineCredentials` tells pi there are no env vars and no files, so it only sees what this user saved.

Routes:
- `GET /api/providers` → pi's catalog, filtered to ones you can log in to, popular ones first, plus *your* saved credentials (hints only).
- `GET /api/models` → `available(userId)`: pi asks your store "which providers do you have?" and returns their models.
- `GET/PUT /api/settings…` → `SettingsService` in [`settings/service.ts`](../packages/core/src/settings/service.ts). Saving looks for your row: if it exists, update it; if not, insert one.

On the Providers page, [`DefaultModelCard.tsx`](../packages/client/src/screens/providers/DefaultModelCard.tsx) groups your models by provider (`groupModelsByProvider`) for Opaline's `ModelPicker`. If your saved default stops being usable (you removed that key), `chooseShownModel` falls back to the first available model.

### How it fits
In Phase 2, new agents start with your default model. In Phase 3, `forUser(userId)` is exactly what the runtime uses to call the model for that user's agent.

### What's next
API keys cost money per request; many people already pay for a subscription → **1.7 Subscriptions**.

---

## 1.7 — Subscriptions

### What it does
Lets you use a **ChatGPT**, **Claude** or **GitHub Copilot** subscription instead of an API key, by signing in with that provider (OAuth).

### What OAuth is

You want O to use your Claude subscription, but you must **never** give O your Anthropic password. So:
1. O sends you to **Anthropic's own website** to log in.
2. Anthropic asks "let this app use your account?" and you approve.
3. Anthropic gives O a **token** that allows only that, and you can revoke it any time.

You get an **access token** (short-lived, about an hour, sent with each model call) and a **refresh token** (long-lived, used to get a new access token). Both are encrypted in the vault like an API key, with `kind = "oauth"`.

### The two flavours

**A. Browser + callback (Claude, ChatGPT)**
```
1. pi builds a sign-in link → your browser opens it
2. you log in on claude.ai / openai.com and approve
3. the provider redirects your browser to  http://localhost:53692/callback?code=XYZ
                                           (ChatGPT: 127.0.0.1:1455)
4. a tiny web server pi started on that port catches the code
5. pi swaps the code for tokens (server-to-server)
6. tokens → credential store → encrypted
```
The code in step 3 is useless on its own. It only works with a secret pi made up in step 1 and never sent through the browser (**PKCE**). That's why a stolen redirect URL can't be used, and why a pasted URL fails if the server restarted in between: the secret was gone.

**Paste fallback:** if your browser isn't on the same machine as the server, step 3 can't reach it. So the dialog also shows a box where you paste the final URL from your browser's address bar. pi races the two, and whichever arrives first wins.

**B. Device code (Copilot)**
```
1. pi asks GitHub for a code → "AB12-CD34"
2. you open github.com/login/device and type it
3. pi keeps asking GitHub "approved yet?" → yes → tokens → saved
```
This is how smart TVs sign you in. There's no redirect, so it works from anywhere.

### How it works: turning a terminal flow into an app flow ([`logins.ts`](../packages/core/src/models/logins.ts))

pi's login is written for a terminal. It calls **callbacks**:
- `notify({ type: "auth_url", url })`: "show the user this link";
- `notify({ type: "device_code", userCode })`: "show this code";
- `prompt({ type: "manual_code" })`: "ask the user something and give me the answer".

Our UI is in another process (maybe another machine), so we can't print to a terminal or wait for keyboard input. Instead, **the server runs the flow and keeps a small state object the app polls.** That's the `LoginService` class. Its public methods are the four routes:

```
start(userId, provider)   → begins a sign-in, returns its state (with an id)
get(userId, id)           → the current state
answer(userId, id, text)  → what the user typed
cancel(userId, id)        → stop it
```

Inside, each step of pi's sign-in has its own private method:
- `runSignIn` calls pi and waits for the whole sign-in to finish;
- `handleEvent` turns pi's "show this" into state;
- `handlePrompt` turns pi's "ask this" into a text box plus a waiting promise.

```
App                                  Server (logins.ts)                          pi
───                                  ──────────────────                          ──
POST /api/logins {anthropic}  ─────▶ start(): flow abc, owner u_42
                                     state = starting
                                     models.login(…callbacks…) ─────────────────▶
                              ◀───── { id: "abc" }
                                                                  notify(auth_url) ◀─
                                     state = waiting + url
GET /api/logins/abc (every second)
                              ◀───── waiting + url  → app opens the link
                                                                  prompt(paste)    ◀─
                                     keeps pi's "answer" function for later
                                     state = prompt
   …you approve in the browser → pi's callback server gets the code…
                                                         pi cancels the paste box ◀─
                                     state = waiting "Finishing sign-in…"
                                                                  tokens saved     ◀─
                                     state = connected
GET /api/logins/abc           ◀───── connected → "Claude is connected", models refresh
```

Worth noticing:
- **The answer trick.** pi's `prompt()` must return a **Promise**: an answer that arrives later. `handlePrompt` creates that promise and keeps its `resolve` function in `flow.pendingAnswer`. When you submit the paste box, `POST /api/logins/abc/answer` calls `answer()`, which calls `resolve(value)`, and pi carries on as if you'd typed it in a terminal.
  ```ts
  return new Promise<string>((resolve, reject) => {
    flow.pendingAnswer = { resolve, reject }   // answer() will call resolve later
    ...
  })
  ```
- **"Not started" doesn't block.** `start()` begins `runSignIn` without waiting for it (`void this.runSignIn(…)`) and answers the app immediately. The sign-in keeps running in the background while the app polls.
- **Polling, not pushing.** Asking every second is simple and fine for something that takes 30 seconds. Chat (Phase 3) needs real streaming, so it uses SSE instead.
- **It keeps polling in the background**, because while you're in the browser signing in, the app *is* in the background.
- **Ownership.** Every lookup checks the flow's owner, so another user asking for flow `abc` gets 404.
- **Cleanup.** Cancel aborts pi (freeing the port). Finished flows are forgotten after a minute, abandoned ones after 15.
- **Safe errors.** Provider errors can contain URLs and response bodies; the user sees a short summary.
- **One provider credential slot.** Signing in with Claude replaces a saved Anthropic API key, and the dialog warns you.

The UI side is in [`screens/providers/`](../packages/client/src/screens/providers):
- [`SubscriptionsCard.tsx`](../packages/client/src/screens/providers/SubscriptionsCard.tsx): the three rows with Sign in / Sign out.
- [`SignInDialog.tsx`](../packages/client/src/screens/providers/SignInDialog.tsx): its header comment lists the four steps, and the code follows them in order (start, poll every second, show, answer). `SignInSteps` renders whatever the state says (message, link, code, paste box, connected, error). `useOpenSignInPageOnDesktop` opens the link automatically in the desktop app.

### How it fits
When the server moves to the cloud (Phase 9), the browser's redirect to `localhost` lands on *your laptop*, not the server, so the paste box and Copilot's device code become the main paths. Many users signing in to Claude at the same moment would also compete for pi's fixed callback port; whoever loses gets the paste box. Both cases already work, and Phase 9 may add a proper public callback URL.

### What's next
Everything above needs a face → **1.8 Apps**.

---

## 1.8 — Apps

### What it does
One React UI ([`packages/client`](../packages/client)) that runs inside **Electron** (the desktop app) and inside a **browser** (the web app). The two differ only in a small config object.

### How it works: Electron's three kinds of code

This is the most confusing part of Electron:

| Process | File | Can do |
|---|---|---|
| **Main** | [`desktop/src/main.ts`](../apps/desktop/src/main.ts) + helpers | Full Node.js: files, OS keychain, windows. Invisible. |
| **Renderer** | [`desktop/src/renderer/main.tsx`](../apps/desktop/src/renderer/main.tsx) | A web page (Chromium) that draws the UI. **Cannot** touch files or the OS. |
| **Preload** | [`desktop/src/preload.ts`](../apps/desktop/src/preload.ts) | Runs just before the page. The **only bridge** between page and main. |

Why so strict? The page shows content, and content can be hostile (later: agent output, web pages). If the page had Node access, one malicious string could read your files. So the window is `sandbox: true` + `contextIsolation: true`, and the preload exposes only this:

```ts
window.desktop = { serverUrl, platform, tokens: { get, set, clear } }
```

**The main process, one file per job:**
- [`main.ts`](../apps/desktop/src/main.ts) **opens the window** and **opens outside links in your real browser** (this is how subscription sign-in opens claude.ai). It also answers the preload's messages.
- [`app-protocol.ts`](../apps/desktop/src/app-protocol.ts) **serves the UI.** In dev the window loads Vite (`http://localhost:5174`); packaged, it loads `app://desktop/index.html`. This custom protocol serves the built files and refuses anything outside the UI folder, like `app://desktop/../../etc/passwd`.
- [`session-token.ts`](../apps/desktop/src/session-token.ts) **keeps your token** encrypted with **`safeStorage`** (macOS Keychain, Windows DPAPI, Linux keyring) in a file called `session.bin`. Another program reading that file gets garbage.

Preload and main talk with **IPC** (inter-process messages): `config:get`, `tokens:get`, `tokens:set`, `tokens:clear`. `sendSync` waits for an answer; `send` doesn't.

### How it works: the web version

[`apps/web/src/main.tsx`](../apps/web/src/main.tsx) renders the **same** `<ClientApp>` with:
- `serverUrl: ""` (same origin): Vite **proxies** `/api/*` to the server, so the browser sees one website and CORS never comes up;
- tokens in `localStorage`.

**That's the entire difference between desktop and web: a config object.**

### How it works: inside `ClientApp` ([`App.tsx`](../packages/client/src/App.tsx))

```
ConfigProvider        useConfig()  serverUrl, tokens, desktop or web
ClientProvider        useClient()  the ApiClient, the one object that talks to the server
QueryClientProvider   useQuery()   TanStack Query: fetching + caching
TooltipProvider       Opaline tooltips
  Gate                server down → error · signed out → Login · signed in → the app
```

- **Gate** asks the server "who am I?". No session means the sign-in screen; a session means the router.
- **TanStack Query.** `useQuery({ queryKey, queryFn })` fetches, caches, and tracks loading and errors. After a change, `invalidateQueries()` makes screens refetch. **Sign out** calls `resetQueries()`, which throws away everything cached for that user and refetches, so the next user never sees the previous user's data and Gate shows the sign-in screen.
- **TanStack Router** with **hash URLs** (`#/settings/providers`). The part after `#` never goes to a server, so it works the same on `http://` and `app://`.
- **[`lib/client.ts`](../packages/client/src/lib/client.ts)** is the only file that talks to the server. The `ApiClient` class has `auth` (Better Auth's client) and one method per route, all going through one private `send()`. `send()` adds the token, turns the body into JSON, and throws an `ApiError` with the server's message if the answer isn't OK. The shapes the server returns are in [`lib/types.ts`](../packages/client/src/lib/types.ts).
- **Calling it from a component:**
  ```ts
  const client = useClient()
  const providers = useQuery({ queryKey: ["providers"], queryFn: () => client.providers() })
  ```

**Screens:**
```
screens/
├── Login.tsx                 sign in, or create an account
├── Layout.tsx                top bar, nav, sign out
├── Home.tsx                  agents (empty for now) + "connect a model" nudge
└── providers/
    ├── ProvidersPage.tsx     stacks the three cards below
    ├── DefaultModelCard.tsx  the model new agents start with
    ├── SubscriptionsCard.tsx ChatGPT / Claude / Copilot rows
    ├── SignInDialog.tsx      the subscription sign-in walkthrough (1.7)
    ├── ApiKeysCard.tsx       providers you can add a key for
    ├── ApiKeyDialog.tsx      paste / replace / remove one key
    └── use-providers.ts      shared "providers + saved credentials" query
```

**Opaline only.** Every button, card, dialog and icon comes from `@opaline/ui`, your own component library. Missing pieces get added there first.

### How it fits
Phase 2 adds agent screens, Phase 3 the live chat (Opaline's `AgentThread`), and Phase 10 a phone app that reuses this client logic.

### What's next
Phase 1 is done. **Phase 2 — Agents:** each user creates their own named agents, each with a soul and a folder. See the [roadmap](../ROADMAP.md#phase-2--agents).

---

## Glossary

| Term | Plain meaning |
|---|---|
| **Control plane** | The one central server that holds all users and agents and tells computers what to do. |
| **Monorepo / workspace** | Many packages in one repo, importing each other by name. |
| **Turborepo** | Runs a script in every package, in order, with caching. |
| **Type stripping** | Node 26 runs `.ts` by deleting the types. |
| **Postgres / PGlite / Drizzle** | The database / the same one, inside our process / TypeScript tables and typed queries. |
| **Migration** | A SQL file that changes tables, run once, in order. |
| **Hashing (scrypt)** | One-way scrambling for passwords; checked by hashing again. |
| **Session / bearer token** | "Token X is user Y until Z" / sending that token in a header. |
| **Middleware** | A function that runs before routes; can stop a request or add info. |
| **Zod** | Describes the shape data must have, and checks it. |
| **AES-256-GCM** | Encryption that also detects tampering. |
| **IV** | Random bytes that make each encryption unique. |
| **Interface** | A list of functions something must provide; lets you swap what's behind it. |
| **OAuth** | Sign in on the provider's site; the app gets a limited, revocable token. |
| **PKCE** | Makes a stolen OAuth redirect useless without the app's secret. |
| **Device code** | "Type this code on another screen." OAuth without redirects. |
| **Promise / resolve** | A value that arrives later / the function that delivers it. |
| **AbortController** | A standard cancel button for async work. |
| **CORS / origin** | Browser rule about which sites may call your API / protocol + host + port. |
| **Electron main / renderer / preload** | Invisible Node process / the web page / the narrow bridge. |
| **IPC** | Messages between Electron's processes. |
| **safeStorage** | Electron's access to the OS keychain. |
| **TanStack Query** | Fetch + cache + refetch for server data in React. |
| **Hash routing** | URLs like `#/settings`; works on any origin. |

---

## Try it yourself

**Two users, two worlds.** Create an account, add a key, sign out, create a second account. The second one has no keys and no models.

**Look inside the database** (with `DATABASE_URL` set; the built-in one has no outside connection). Can you find an API key?
```bash
psql "$DATABASE_URL" -c "select user_id, provider, kind, hint, substr(secret, 1, 30) from provider_credential;"
```

**See that passwords are hashed:**
```bash
psql "$DATABASE_URL" -c "select substr(password, 1, 30) from account;"
```

**Call the API without signing in.** You should get a 401:
```bash
curl -i http://127.0.0.1:3000/api/providers
```

**Watch the requests:** run the web version (`pnpm dev:web`), open DevTools → Network, and click around. Every row is one of the stories above.

**Run the tests and read them.** They're short and read like specs:
```bash
pnpm test
```
- [`apps/server/test/api.test.ts`](../apps/server/test/api.test.ts): accounts and isolation through the real API.
- [`packages/core/test/vault.test.ts`](../packages/core/test/vault.test.ts): encryption, tampering, per-user credential stores.
- [`packages/core/test/models.test.ts`](../packages/core/test/models.test.ts): provider order, saving and removing keys, settings.
- [`packages/core/test/logins.test.ts`](../packages/core/test/logins.test.ts): the whole sign-in flow against a fake provider.

**Suggested reading order:** `server/config.ts` → `server/app.ts` → `http/require-user.ts` → `routes/providers.ts` → `core/models/service.ts` → `vault/credential-store.ts` → `vault/cipher.ts` → `client/lib/client.ts` → `client/App.tsx` → `screens/providers/ApiKeysCard.tsx` → `core/models/logins.ts` + `SignInDialog.tsx`.
