# 4.5 The Memory page (and the thread fixes that came with it)

This covers everything not yet committed, in O and in Opaline, in the order
to read it. It goes bottom-up: the stored documents first, then the service
and the HTTP routes, then the page, and last the fixes to how a chat shows
tool calls.

```
 Opaline (@opaline/ui)                 O
 ─────────────────────                 ───────────────────────────────────────────────
                                        @app/memory  CoreDocsPart.listAll, countChanges
                                              │
                                        @app/core    MemoryService   (who may see what)
                                              │
                                        server       /api/memory/*   (HTTP)
                                              │
 LineDiffView, DiffCounts  ───────────► client       screens/memory/* (the page)

 thread: thinking gets its own row ◄──  core         pi-tool-calls: words stream early
                                                      memory-tool: "Using memory", missing doc ≠ error
```

---

## 1. Memory package: list everything, count changes

**Read:** [changes.ts](../packages/memory/src/parts/changes.ts) → [core-docs.ts](../packages/memory/src/parts/core-docs.ts)

- **`countChanges(patch)`** counts the lines a stored diff added and removed,
  so the history can show "+1 −1" without diffing again. There is one subtlety.
  When you add a line to the end of `"a\nb"`, the diff removes `b` and adds it
  back with a newline. That's a single new line, not +2 −1, so it isn't counted
  twice.
- **`history()`** now returns `added` / `removed` for each change.
- **`listAll(userId)`** lists every document the user has: shared ones, every
  agent's own, and deleted ones too. The agent-facing `list()` only shows one
  agent what it can see. This one is for you.
- The package also re-exports `DocumentListing` and `DocumentOperation`.

Tests: `countChanges` in [core-docs.test.ts](../packages/core/test/core-docs.test.ts).

## 2. Core: `MemoryService`, the page's view of memory

**Read:** [memory-service.ts](../packages/core/src/memory/memory-service.ts), then where it's built in [index.ts](../packages/core/src/index.ts)

`CoreDocsPart` thinks in scopes (user + maybe agent). The page thinks in places:

```ts
type MemoryPlace = { path: string; agentId?: string }
```

`MemoryService` turns one into the other and checks the place is allowed.
The `scopeFor` rules are:

- `/memories/agent/...` needs an `agentId`, and that agent must be yours;
- any other path under `/memories/` is shared.

Its methods: `list`, `read`, `create`, `save` (with the version you started from), `remove`,
`history`, `version`, `restore`, `redact`.

It also adds what the page shows but the store doesn't know:

- the **agent's name** (or "a deleted agent");
- the **chat** a change happened in (from its `runId`);
- the **before and after text** of a version, so the page can draw the diff.

This replaces 2.7's `agents/memory.ts`, which is deleted along with its test.

Tests: [memory-service.test.ts](../packages/core/test/memory-service.test.ts).

## 3. Server: `/api/memory`

**Read:** [routes/memory.ts](../apps/server/src/routes/memory.ts) → [app.ts](../apps/server/src/app.ts) (mounted at `/api/memory`)

| Route | Does |
|---|---|
| `GET /` | every document |
| `GET / POST / PUT / DELETE /document` | read, create, save, delete one |
| `GET /history`, `GET /version` | its changes; one version's before/after |
| `POST /restore`, `POST /redact` | go back to a version; take text out of every version |

The place comes from the query (GETs, DELETE) or the body. Memory errors already
map to 404 / 400 / 409 (that was done in 4.3). A 409 means an agent saved a newer
version while you were editing.

The old per-agent memory routes are gone from the agents routes and their tests.
Tests: [apps/server/test/memory.test.ts](../apps/server/test/memory.test.ts).

## 4. Opaline: `LineDiffView` and `DiffCounts`

**Read (opaline-ui):** `packages/ui/src/lib/line-diff.ts` → `packages/ui/src/components/line-diff.tsx`

These are ported from Spar's notebook diff, because O uses only Opaline for UI.

- `lineDiff(before, after)` compares line by line. `wordDiff` marks the
  words that changed on an edited line.
- `<LineDiffView before after />` shows added lines in green and removed lines
  in red, dims unchanged lines, and folds long unchanged stretches.
- `<DiffCounts added removed />` shows the small "+2 −1".

Tests: `packages/ui/test/line-diff.test.ts`.

## 5. Client: the Memory page

**Read:** [lib/types.ts](../packages/client/src/lib/types.ts) and [lib/client.ts](../packages/client/src/lib/client.ts) (the memory methods), then in `screens/memory/`:

1. [use-memory.ts](../packages/client/src/screens/memory/use-memory.ts): the queries. Every key starts with
   `"memory"`, so one invalidate refreshes everything. `useMemoryLive()` refreshes when a
   tool finishes or a run ends, so the page updates when an agent saves something mid-chat.
2. [MemoryPage.tsx](../packages/client/src/screens/memory/MemoryPage.tsx): the list on the left and the open document on the right.
3. [DocumentList.tsx](../packages/client/src/screens/memory/DocumentList.tsx): grouped as Shared, then "*Agent*'s own", then Deleted.
4. [DocumentPanel.tsx](../packages/client/src/screens/memory/DocumentPanel.tsx): name, who sees it, Document | History.
5. [DocumentEditor.tsx](../packages/client/src/screens/memory/DocumentEditor.tsx): edit and save. It remembers the
   **base version** you started from. A newer version is shown only if you have no
   unsaved edits. If you do, Save gets a 409 and offers Reload, so your edit never
   silently overwrites an agent's (or the other way round).
6. [HistoryList.tsx](../packages/client/src/screens/memory/HistoryList.tsx): each change shows who, when, in which chat, and +/−.
   Open one to see its `LineDiffView` and restore it.
7. [NewDocumentDialog.tsx](../packages/client/src/screens/memory/NewDocumentDialog.tsx), [RedactDialog.tsx](../packages/client/src/screens/memory/RedactDialog.tsx), [words.ts](../packages/client/src/screens/memory/words.ts).

Wiring: the `/memory` route in [App.tsx](../packages/client/src/App.tsx) and a "Memory" link in
[Layout.tsx](../packages/client/src/screens/Layout.tsx). The old Memory card and dialog on the agent page are removed.

## 6. What the agent sees, tightened

**Read:** [format.ts](../packages/memory/src/format.ts) → [memory-tool.ts](../packages/core/src/tools/memory-tool.ts)

The page showed "Reading USER.md: Failed". The agent had tried to view a
document that didn't exist yet, which is normal and not a failure. Two fixes:

- The system prompt now says the listed documents are *all* of them, and that
  one that isn't listed doesn't exist yet. The empty case tells the agent to create one.
- Viewing a missing document returns plain text ("doesn't exist yet. Use create
  to start it.") instead of an error.

## 7. Tool calls in the chat: no thinking inside, no flicker

Two things looked wrong in the thread:

- a thought showed up inside a tool's panel;
- a thought appeared and vanished, then the tool row showed a placeholder,
  and only at the end its real words ("Updated USER.md").

**O. Read:** [pi-tool-calls.ts](../packages/core/src/runtime/pi-tool-calls.ts) (`continueToolCall` → `liveWordsOf` → `finishedFields`)

- Tools with their **own words** (like memory's "Reading USER.md") used to get them
  only when the call ended. Now they stream while the arguments stream.
- A field counts only once the model has moved past it, so you never see half a path.
- The words go out once every required argument is in. Until then the row says
  something plain, like "Using memory" (`wordsFor` in memory-tool.ts).
- `labelKeys` is sent only for words the model wrote itself, not for a tool's own.

Tests: "uses a tool's own words when it has them" in [pi-runtime.test.ts](../packages/core/test/pi-runtime.test.ts).
Docs: one line in [tools.md](tools.md).

**Opaline. Read:** `packages/ui/src/thread/group.ts` → `steps.tsx` → `messages.tsx`

- `groupParts` no longer ties thinking to the tool next to it. A thought is
  always its own row. `bindThinking`, the `Thinking` component and its labels are deleted.
- `ReasoningStep` keeps a finished thought that is only a heading, instead of
  dropping it the moment it settles. Dropping it was the flicker.
- Docs (`apps/docs/.../api.mdx`) and `questions.test.ts` are updated to match.

---

## File by file

Every changed file, in reading order. **New**, **Changed** and **Deleted** say what happened to the file.

### O: memory package (`packages/memory`)

| File | | What it is, and what changed |
|---|---|---|
| `src/parts/changes.ts` | Changed | Diffs between versions. Adds `countChanges`: the "+1 −1" for a change. |
| `src/parts/core-docs.ts` | Changed | The documents store. Adds `listAll` (everything you have, deleted too), the `DocumentListing` type, and `added` / `removed` on each history entry. |
| `src/index.ts` | Changed | Exports `DocumentListing` and `DocumentOperation`. |
| `src/format.ts` | Changed | The "## Your memory" prompt text. Says the listed documents are all of them; the empty text says "create one". |

### O: core (`packages/core`)

| File | | What it is, and what changed |
|---|---|---|
| `src/memory/memory-service.ts` | New | What the Memory page calls. A place becomes a scope, with an ownership check; adds agent names, the chat of a change, and before/after text. |
| `src/agents/memory.ts` | Deleted | 2.7's per-agent memory service, replaced by the above. |
| `src/index.ts` | Changed | Builds `MemoryService` with `runs` too (for chat links) and exports its types. |
| `src/tools/memory-tool.ts` | Changed | The agent's memory tool. A missing document is "doesn't exist yet", not an error; the words say "Using memory" until the path is known. |
| `src/runtime/pi-tool-calls.ts` | Changed | Turns pi's streaming tool calls into AG-UI events. Tools with their own words now stream them as soon as their required fields are finished, not at the end. |

### O: core tests (`packages/core/test`)

| File | | What changed |
|---|---|---|
| `memory-service.test.ts` | New | The list says whose each document is; history names the agent and the chat (and survives the chat being deleted); a version's before/after text. |
| `memory.test.ts` | Deleted | Tested the deleted 2.7 service. |
| `core-docs.test.ts` | Changed | `countChanges` counts a line added at the end as one line. |
| `memory-tool.test.ts` | Changed | Viewing a missing document answers "doesn't exist yet". |
| `pi-runtime.test.ts` | Changed | A tool's own words arrive before the call ends. |
| `runner.test.ts`, `memory-recall.test.ts` | Changed | The new empty-memory text. |

### O: server (`apps/server`)

| File | | What it is, and what changed |
|---|---|---|
| `src/routes/memory.ts` | Changed (rewritten) | Was per-agent routes; now `/api/memory` for every document: list, read, create, save, delete, history, version, restore, redact. |
| `src/app.ts` | Changed | Mounts it at `/api/memory` instead of `/api/agents/:agentId/memory`. |
| `test/memory.test.ts` | New | The routes end to end: a shared document's whole life with history, an agent's own documents and path checks, and one user never seeing another's. |
| `test/agents.test.ts` | Changed | The old agent-memory route tests removed. |

### O: client (`packages/client`)

| File | | What it is, and what changed |
|---|---|---|
| `src/lib/types.ts` | Changed | The memory types the server sends: `MemoryPlace`, `MemoryDocumentInfo`, `MemoryChange`… |
| `src/lib/client.ts` | Changed | The HTTP calls for them; the old per-agent memory calls removed. |
| `src/screens/memory/use-memory.ts` | New | The queries, and `useMemoryLive` to refresh when an agent saves mid-chat. |
| `src/screens/memory/MemoryPage.tsx` | New | The page: list on the left, open document on the right, "New document". |
| `src/screens/memory/DocumentList.tsx` | New | The list, grouped Shared / *Agent*'s own / Deleted. |
| `src/screens/memory/DocumentPanel.tsx` | New | The open document's header, and the switch between Document and History. |
| `src/screens/memory/DocumentEditor.tsx` | New | Edit, save (with base version), Reload on a conflict, delete, take text out. |
| `src/screens/memory/HistoryList.tsx` | New | Every change with who, when, which chat, +/−; its diff; restore. |
| `src/screens/memory/NewDocumentDialog.tsx` | New | Start a document, shared or one agent's own. |
| `src/screens/memory/RedactDialog.tsx` | New | Take a piece of text out of every version. |
| `src/screens/memory/words.ts` | New | Wording helpers: short names, whose a document is, sizes, what a change did, when. |
| `src/App.tsx` | Changed | The `/memory` route. |
| `src/screens/Layout.tsx` | Changed | "Memory" in the nav. |
| `src/screens/agent/AgentPage.tsx` | Changed | The old Memory card removed. |
| `src/screens/agent/use-agent.ts` | Changed | The old memory hooks removed. |
| `src/screens/agent/DeleteAgentCard.tsx` | Changed | Says only the agent's own documents go; shared memory stays. |
| `src/screens/agent/MemoryCard.tsx`, `MemoryDialog.tsx` | Deleted | 2.7's memory UI. |

### O: docs

| File | | What changed |
|---|---|---|
| `docs/memory-page.md` | New | This file. |
| `docs/phase-4-memory.md` | Changed | The 4.5 section; Phase 4 marked done. |
| `ROADMAP.md` | Changed | Phase 4 marked done. |
| `docs/memory-in-the-turn.md` | Changed | The new empty text; a missing document isn't an error. |
| `docs/tools.md` | Changed | When a tool's own words go out. |

### Opaline (`opaline-ui`)

| File | | What it is, and what changed |
|---|---|---|
| `packages/ui/src/lib/line-diff.ts` | New | The diff logic: `lineDiff`, `wordDiff`, `diffCounts`. |
| `packages/ui/src/components/line-diff.tsx` | New | `LineDiffView` (the drawn diff) and `DiffCounts` ("+2 −1"). |
| `packages/ui/src/index.ts` | Changed | Exports both. |
| `packages/ui/test/line-diff.test.ts` | New | The diff logic's tests. |
| `packages/ui/src/thread/group.ts` | Changed | Groups a message's parts into rows. No longer attaches thinking to tools (`bindThinking` deleted). |
| `packages/ui/src/thread/steps.tsx` | Changed | Draws each row. `Thinking` inside a tool's panel deleted; a finished heading-only thought keeps its row. |
| `packages/ui/src/thread/messages.tsx` | Changed | Renders tool rows without thinking props. |
| `packages/ui/src/thread/config.tsx` | Changed | The "thought before / after" labels removed. |
| `packages/ui/src/thread/index.ts` | Changed | Stops exporting `Thinking`. |
| `packages/ui/test/questions.test.ts` | Changed | Expects thinking as its own rows. |
| `apps/docs/content/docs/agent-thread/api.mdx` | Changed | The two removed labels taken out of the docs. |

---

## Planned commits

- **O, main:** one commit, `4.5 Memory page: …`, including §6 and §7. Then push.
- **Opaline, opaline-v1:**
  1. `feat(ui): LineDiffView and DiffCounts`
  2. `fix(thread): thinking keeps its own row, never inside a tool's panel`

  Then push.
