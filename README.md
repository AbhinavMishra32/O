# O

AI agent platform: every user gets their own team of agents. "O" is a code name.

- [ARCHITECTURE.md](ARCHITECTURE.md): what we are building
- [ROADMAP.md](ROADMAP.md): the phases, and what each one adds
- [docs/](docs): how each phase works, step by step

## Run it

Needs Node 26+ and pnpm. UI components are Opaline, in [`packages/ui`](packages/ui).

```bash
pnpm install
pnpm dev          # server (:3000) + desktop app (Electron)
pnpm dev:web      # server (:3000) + web app (:5173)
```

Create an account on the sign-in screen (anyone can). Then, under **Providers**, sign in with a ChatGPT, Claude or GitHub Copilot subscription, or add an API key.

Data lives in `~/.o`: a Postgres database that runs inside the server (nothing to install) and generated secrets. In `.env`, `DATA_DIR` puts it elsewhere and `DATABASE_URL` uses a Postgres server instead. See `.env.example`.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
```
