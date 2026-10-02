# O

Personal AI agent. "O" is a code name — see [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

Needs Node 26+ and pnpm. UI components come from [Opaline UI](../opaline-ui), linked from `../opaline-ui/packages/ui` (build it once with `npm run build -w @opaline/ui` there).

```bash
pnpm install
pnpm dev          # server (:3000) + desktop app (Electron)
pnpm dev:web      # server (:3000) + web app (:5173)
```

First launch asks you to create the owner account; sign-up closes after that. Then, under **Providers**, sign in with a ChatGPT, Claude or GitHub Copilot subscription, or add an API key.

Data lives in `~/.o` (SQLite + generated secrets). Set `DATA_DIR` in `.env` to put it elsewhere — see `.env.example`.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
```
