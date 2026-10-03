# O

AI agent platform: every user gets their own team of agents. "O" is a code name.

- [ARCHITECTURE.md](ARCHITECTURE.md): what we are building
- [ROADMAP.md](ROADMAP.md): the phases, and what each one adds
- [docs/](docs): how each phase works, step by step

## Run it

Needs Node 26+ and pnpm. UI components come from [Opaline UI](../opaline-ui), linked from `../opaline-ui/packages/ui` (build it once with `npm run build -w @opaline/ui` there).

```bash
pnpm install
pnpm dev          # server (:3000) + desktop app (Electron)
pnpm dev:web      # server (:3000) + web app (:5173)
```

Create an account on the sign-in screen (anyone can). Then, under **Providers**, sign in with a ChatGPT, Claude or GitHub Copilot subscription, or add an API key.

Data lives in `~/.o` (SQLite + generated secrets). Set `DATA_DIR` in `.env` to put it elsewhere — see `.env.example`.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
```
