# How tools work

Everything that happens when an agent uses a tool: what a tool is, what the model actually sees, where the tool runs, how the call streams to your screen, how it's saved, and how it goes back to the model next turn. Built in [4.1](phase-4-memory.md#41--tools); the words a call is shown in, in [4.2](phase-4-memory.md#42--tool-words).

If you haven't read [live-updates.md](live-updates.md), skim its first four sections first: tools ride on the same saved and live events.

- [1. The idea in one picture](#1-the-idea-in-one-picture)
- [2. What a tool is](#2-what-a-tool-is)
- [3. What the model sees, and what "calling a tool" really means](#3-what-the-model-sees-and-what-calling-a-tool-really-means)
- [4. One turn, step by step](#4-one-turn-step-by-step)
- [5. Where the tool runs: inside pi's loop](#5-where-the-tool-runs-inside-pis-loop)
- [6. The bridge: our tool → pi's tool](#6-the-bridge-our-tool--pis-tool)
- [7. Streaming a call to the app](#7-streaming-a-call-to-the-app)
- [7a. A call's words](#7a-a-calls-words)
- [8. Saving: the call and its result are messages](#8-saving-the-call-and-its-result-are-messages)
- [9. Next turn: history goes back to the model](#9-next-turn-history-goes-back-to-the-model)
- [10. On screen](#10-on-screen)
- [11. When things go wrong](#11-when-things-go-wrong)
- [12. Safety: who a tool can reach](#12-safety-who-a-tool-can-reach)
- [13. Writing a new tool](#13-writing-a-new-tool)
- [14. Where everything is](#14-where-everything-is)

---

## 1. The idea in one picture

**The model never runs anything.** It can only *ask*: "please call `clock` with `{}`". Our server runs the tool and tells the model what happened. Then the model goes on: answers, or asks for another tool.

```text
 you: "what time is it?"
        │
        ▼
 ┌─────────────── one run (one turn) ───────────────────────────────────────┐
 │                                                                          │
 │  server ──request──► model:  "here's the chat, and the tools you have"   │
 │  server ◄──reply──── model:  "call clock with {}"         (a tool call)  │
 │                                                                          │
 │  server runs clock  →  "It's 9:00."                       (a result)     │
 │                                                                          │
 │  server ──request──► model:  "...the chat, your call, and its result"    │
 │  server ◄──reply──── model:  "It's nine."                 (no tool call: │
 │                                                            the turn ends)│
 └──────────────────────────────────────────────────────────────────────────┘
        │
        ▼
 every step streamed to your app, and saved as messages in the chat
```

One run can go round that loop many times: the model can call a tool, look at the result, call another, and only then answer. The run ends when the model replies **without** asking for a tool.

---

## 2. What a tool is

A tool is one object, a `ToolDef` ([tools/tool.ts](../packages/core/src/tools/tool.ts)):

```ts
const clock: ToolDef<{}> = {
  name: "clock",                          // what the model calls it by
  description: "The current time.",       // what the model reads to decide when to use it
  params: Type.Object({}),                // its arguments, as a TypeBox schema (JSON Schema)
  risk: "read",                           // for Sentinel (Phase 7): read · write · outbound · destructive
  async run(args, context) {              // does the work, answers in text
    return { text: "It's 9:00." }
  },
}
```

Three of those fields are **for the model** (`name`, `description`, `params`): they're all it ever learns about the tool. Two are **for us** (`risk`, `run`): the model never sees them.

`run` gets two things:

- `args`: what the model filled in, already checked against `params`.
- `context` (`ToolContext`): **who and where**, filled in by the server, never by the model:

  ```ts
  { userId, agentId, chatId, runId, signal }
  ```

  `signal` is the run's Stop button: a slow tool should give up when it aborts.

And it answers with `ToolResult`: `{ text, isError? }`. The text is what the model reads back.

The first real tool is the memory tool ([4.4](phase-4-memory.md)); the clock here is the kind of fake one the tests use.

---

## 3. What the model sees, and what "calling a tool" really means

Every request to a model provider is three things side by side:

```text
{
  system:   "You are a careful researcher. …",          ← instructions
  messages: [ user: "what time is it?" ],               ← the conversation
  tools:    [ { name: "clock",                          ← the tool definitions
                description: "The current time.",
                input_schema: { type: "object", properties: {} } } ]
}
```

The tools are **not** inside the messages. They're their own field, and the model reads them as a list of things it may ask for. Each provider spells it slightly differently; pi translates ours into whichever one the model speaks:

| | Tools go in as | The model asks with | The result goes back as |
|---|---|---|---|
| Anthropic | `tools: [{ name, description, input_schema }]` | a `tool_use` block, `stop_reason: "tool_use"` | a `tool_result` block |
| OpenAI | `tools: [{ type: "function", function: { name, description, parameters } }]` | `tool_calls` on the message | a `role: "tool"` message |
| pi (what we see) | `context.tools: AgentTool[]` | a `toolCall` block, `stopReason: "toolUse"` | a `toolResult` message |

"Calling a tool" is just the model writing a special block in its reply instead of (or as well as) text:

```json
{ "type": "toolCall", "id": "t1", "name": "clock", "arguments": {} }
```

and stopping. That's it. Nothing has run yet. The `id` matters: the result must name it, so the model knows which call it answers.

**Why the tools are sent again on every request.** Provider APIs remember nothing between requests. Within one run pi asks the model several times (once more after every tool result), and each request carries the whole thing again: system prompt, every message so far, and the tool list. That's normal; prompt caching makes the repeated part cheap.

---

## 4. One turn, step by step

You type "what time is it?" into a chat whose agent has the `clock` tool.

| # | Where | What happens |
|---|---|---|
| 1 | [runner.ts:113](../packages/core/src/chat/runner.ts) | The Runner starts the run and calls `buildRunInput(run, agent, history, this.tools)`. |
| 2 | [context.ts](../packages/core/src/chat/context.ts) | `RunInput` gets `tools` (the definitions) and `toolContext` (`{ userId, agentId, chatId, runId }`, from the run). |
| 3 | [pi-runtime.ts:82](../packages/core/src/runtime/pi-runtime.ts) | `PiRuntime.run` turns each of our tools into pi's (`toPiTool`, with the `toolContext` tucked inside), and the history into pi messages. |
| 4 | [pi-runtime.ts:95–107](../packages/core/src/runtime/pi-runtime.ts) | `context = { messages, tools }` → `agentLoopContinue(context, config, signal, streamFn)`. pi takes over. |
| 5 | pi | Request 1 to the model. The reply streams back: a `toolCall` block for `clock`. |
| 6 | [pi-runtime.ts:154](../packages/core/src/runtime/pi-runtime.ts) | As it streams, `translateUpdate` turns pi's `toolcall_start / _delta / _end` into AG-UI's `TOOL_CALL_START / _ARGS / _END`, and at the end a saved assistant message holding the call (§7). |
| 7 | pi | The reply ended with a tool call, so pi runs it (§5): finds `clock`, checks the arguments, calls `execute`. |
| 8 | [pi-tools.ts:32](../packages/core/src/runtime/pi-tools.ts) | Our bridge calls `clock.run({}, { ...toolContext, signal })` → `{ text: "It's 9:00." }`. |
| 9 | [pi-runtime.ts:123](../packages/core/src/runtime/pi-runtime.ts) | pi reports `tool_execution_end`; we hand over a `role: "tool"` message with the text. |
| 10 | pi | pi adds the result to its context and makes request 2. The model answers "It's nine." with no tool call, so the loop ends. |
| 11 | [runner.ts:117](../packages/core/src/chat/runner.ts) | All along, the Runner saved every `message.completed` and pushed every live event. The run finishes. |

The Runner didn't change for tools at all: to it, a tool call and a tool result are just two more finished messages.

---

## 5. Where the tool runs: inside pi's loop

On **our server**, in the same Node process as the Runner. Not in your app, and not at the model provider.

Inside `agentLoopContinue`, pi does this after every model reply ([`pi-agent-core/dist/agent-loop.js`](../packages/core/node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js)):

```text
reply = stream the model's answer
if the reply has tool calls:
    for each call (in parallel by default):
        prepare:
            find the tool by name             no such tool  → error result "Tool x not found"
            check arguments against params    don't fit     → error result with what's wrong
            beforeToolCall hook (if any)      blocked       → error result with the reason
        execute:
            tool.execute(id, args, signal)    throws        → error result with the message
        → tool_execution_end event, and a toolResult message
    add the results to the conversation
    ask the model again
else:
    the turn is over
```

A few things worth knowing:

- **Arguments are validated before your code runs.** If the model sends `{ "count": "five" }` for a number, `run` is never called; the model gets the validation error and usually fixes its call.
- **Several calls in one reply run at the same time.** A model can ask for three things at once; pi runs them in parallel unless a tool says it must run alone.
- **`beforeToolCall` is where Sentinel will sit** (Phase 7): a hook that sees every call before it runs and can block it with a reason.
- **A cut-off reply never runs its calls.** If the model hit its output limit mid-call, the arguments may be incomplete, so pi fails those calls and tells the model to try again.

In Phase 5, computer tools (`shell`, `write_file`…) still start here. Their `run` just forwards the command to the computer's daemon over the hub and waits for its answer.

---

## 6. The bridge: our tool → pi's tool

[runtime/pi-tools.ts](../packages/core/src/runtime/pi-tools.ts) is the only place that knows pi's tool format. Whole function:

```ts
export function toPiTool(tool: ToolDef<unknown>, context: Omit<ToolContext, "signal">): AgentTool {
  return {
    name: tool.name,
    label: tool.name,
    description: tool.description,
    parameters: tool.params,

    async execute(_toolCallId, args, signal) {
      const toolSignal = signal ?? new AbortController().signal
      const result = await tool.run(args, { ...context, signal: toolSignal })

      const piResult: AgentToolResult<undefined> = {
        content: [{ type: "text", text: result.text }],
        details: undefined,
      }
      if (result.isError) {
        piResult.isError = true
      }
      return piResult
    },
  }
}
```

- `name`, `description`, `parameters`: what pi sends to the model.
- `context` is **closed over**: each run gets its own pi tools, made with that run's `userId`, `agentId`, `chatId` and `runId`. That's why `toolContext` sits next to `tools` in `RunInput`: it isn't a second copy of the tools, it's who they act for.
- `execute` adds the run's `signal`, calls our `run`, and wraps our `{ text, isError }` in pi's result shape.
- We don't catch errors here. If `run` throws, pi catches it and reports it as an error result (§11).

---

## 7. Streaming a call to the app

pi streams a reply as numbered blocks (`contentIndex`). AG-UI streams each block as its own message, by id. A tool call is one more kind of block: `translateUpdate` in [pi-runtime.ts](../packages/core/src/runtime/pi-runtime.ts) hands its events to [pi-tool-calls.ts](../packages/core/src/runtime/pi-tool-calls.ts) (`startToolCall`, `continueToolCall`, `finishToolCall`):

```text
pi                                      AG-UI (live, to your devices)                       saved
toolcall_start  index 0                 TOOL_CALL_START { toolCallId: t1,
                                                          toolCallName: "clock",
                                                          parentMessageId: a1 }
toolcall_delta  index 0  '{"te'         TOOL_CALL_ARGS  { toolCallId: t1, delta: '{"te' }
toolcall_delta  index 0  'xt":"hi"}'    TOOL_CALL_ARGS  { toolCallId: t1, delta: 'xt":"hi"}' }
toolcall_end    index 0                 TOOL_CALL_END   { toolCallId: t1 }
                                                                                            message.completed
                                                                                            { id: a1, role: "assistant",
                                                                                              toolCalls: [t1 …] }
tool_execution_end                                                                          message.completed
                                                                                            { role: "tool", toolCallId: t1,
                                                                                              content: "You said: hi" }
```

How it's kept straight:

- **`OpenBlock`** remembers each block pi has started, by its index: the AG-UI message id we gave it (`a1`), its kind, and for a tool call, the `toolCallId` once `TOOL_CALL_START` has gone out.
- **`parentMessageId`** links the live call to the assistant message (`a1`) that will hold it once saved, so the app can match the two.
- **The arguments stream as raw JSON text**, piece by piece. They're only valid JSON at the end.
- **A provider that doesn't name the call at the start.** Most give the id and name with `toolcall_start`. If one doesn't, we don't stream that call: at `toolcall_end` we send `START`, the whole `ARGS`, and `END` at once (`finishToolCall`).
- **The result isn't streamed.** A tool's result arrives in one piece, so it goes straight out as a saved message, which is pushed live the moment it's saved.

---

## 7a. A call's words

Every call is shown in words that change once it's done, like Codex and Claude Code do:

```text
while it runs     ◌ Finding your chat model files
once it worked    ✓ Found your chat model files
```

**The words are made on the server.** The app only shows them. They come from one of two places:

1. **The tool writes them**, when it always does the same kind of thing. `ToolDef.activity(args)` turns the arguments into both tenses ([tool.ts](../packages/core/src/tools/tool.ts)):

   ```ts
   activity: ({ path }) => ({ activity: `Reading ${path}`, activityDone: `Read ${path}` })
   ```

2. **The model writes them**, for any tool without `activity` (a shell, a browser, a REPL: what it's doing depends on what it runs). [pi-tools.ts](../packages/core/src/runtime/pi-tools.ts) (`parametersFor`) puts two optional arguments **first** in that tool's schema:

   ```json
   { "activity": "Finding your chat model files",
     "activity_done": "Found your chat model files",
     "command": "find . -name '*.ts' | xargs grep -l 'chat model'" }
   ```

   Models write arguments in schema order, so the words come before anything else and the row has a title almost as soon as the call starts. They're optional: a model that skips them still gets its call run, and the row falls back to the tool's name. The tool never sees them: `execute` drops them before `run` (`withoutActivity`).

**They stream from the first letters.** AG-UI has no field for a call's title, so the words go out as AG-UI `CUSTOM` events named `tool.activity` ([events.ts](../packages/protocol/src/events.ts), `ToolActivityEvent`). `continueToolCall` keeps the arguments written so far and reads them with pi's parser for unfinished JSON (`parseStreamingJson`); each time `activity` grows, it sends it again:

```text
pi toolcall_start                → TOOL_CALL_START t1
                                   CUSTOM tool.activity { toolCallId: t1, activity: "", labelKeys: ["activity", "activity_done"] }
pi toolcall_delta '{"activity":"Find'
                                 → TOOL_CALL_ARGS  …
                                   CUSTOM tool.activity { toolCallId: t1, activity: "Find" }
pi toolcall_delta 'ing your chat model files", …'
                                 → TOOL_CALL_ARGS  …
                                   CUSTOM tool.activity { toolCallId: t1, activity: "Finding your chat model files" }
pi toolcall_end                  → TOOL_CALL_END t1
                                   message.completed { …, metadata: { toolActivity: { t1: { activity, activityDone } } } }
```

- **`labelKeys`** tells the app which arguments are only words, so it leaves them out of the input it shows.
- **The past tense isn't streamed.** It's only needed once the call is done, and by then it's saved.
- **A tool's own words** go out as soon as every argument they need is written (a field counts once the model has moved past it, so never from half a path). Until then the row shows the tool's plain words, like "Using memory".

**Saved, the words are on the message, not in the arguments.** The saved call's `arguments` no longer hold `activity` / `activity_done`; the words sit in the message's `metadata.toolActivity`, by call id ([messages.ts](../packages/protocol/src/messages.ts), `ToolActivityWords`). When the call is saved, the event log drops its live `tool.activity` events with its other live events, and `messages()` keeps the saved metadata next to the `runId` it adds.

**Why not a small model writing the words afterwards** (Claude Code does this for some summaries)? It costs about the same as the few extra tokens in the call, it's a second model request per call, and the words would arrive late instead of first.

### Live output while a tool runs

A tool that takes a while can show what it has so far: `context.progress(text)`, the whole text each time. `pi-tools.ts` hands it to pi's `onUpdate`; pi emits `tool_execution_update`; `PiRuntime` streams it as `CUSTOM tool.output { toolCallId, output }`. The row shows the last line beside its title, and all of it when opened. The model never sees it: it reads only the final result. When the result is saved, the event log drops the call's live output. The countdown tool ([countdown-tool.ts](../packages/core/src/tools/countdown-tool.ts)) is the example: "Counting down from 10 · 7".

### Stopped isn't failed

A result that comes back after you pressed Stop (a tool watching `context.signal` gives up) is saved with `metadata: { stopped: true }` and no `error`. The row shows a neutral "Stopped", not a red "Failed". A call cut off while its arguments were still streaming is shown as stopped too.

---

## 8. Saving: the call and its result are messages

A call and its result are two AG-UI messages, saved like any other (`message.completed` in the `event` table):

```ts
// the call: an assistant message of its own, no text, just the call
{ id: "a1", role: "assistant",
  toolCalls: [{ id: "t1", type: "function", function: { name: "clock", arguments: "{}" } }] }

// the result: names the call it answers
{ id: "m1", role: "tool", toolCallId: "t1", content: "It's 9:00." }

// a failed result also carries the text as `error`
{ id: "m2", role: "tool", toolCallId: "t2", content: "The disk is full", error: "The disk is full" }
```

So a whole turn, as saved, reads:

```text
user        "what time is it?"
assistant   toolCalls: [clock {}]          ← the call
tool        t1 → "It's 9:00."              ← its result
assistant   "It's nine."                   ← the answer
```

Two details:

- **`arguments` is a JSON string**, as AG-UI (and OpenAI) define it, not an object. We `JSON.stringify` at save and parse again when replaying.
- **Our tool results are always text.** AG-UI allows a list of parts there; `@app/protocol` narrows `ToolMessage.content` to `string` ([messages.ts](../packages/protocol/src/messages.ts)).

**Saved replaces live, for calls too** ([event-log.ts:270](../packages/core/src/chat/event-log.ts), `forgetLiveEventsOf`). The event log keeps each running run's live events, so a device that connects mid-reply can catch up. Once a message is saved, its live events are dropped: text and thinking by their `messageId`, and a tool call's `TOOL_CALL_*` events by the `toolCallId`s listed in the saved message's `toolCalls`. Otherwise a reconnecting device would replay the call's pieces on top of the saved call.

---

## 9. Next turn: history goes back to the model

The next time you send a message, the whole chat goes back to the model, tool calls included (`toPiMessages`, [pi-runtime.ts:340](../packages/core/src/runtime/pi-runtime.ts)). AG-UI and pi shape it differently, so it's reshaped:

```text
saved (AG-UI)                                     sent to the model (pi)
user        "echo hi"                             user        "echo hi"
assistant   "Let me check."                ┐
assistant   toolCalls: [t1 echo {text:hi}] ┘ ──►  assistant   [ text "Let me check.", toolCall t1 echo {text:"hi"} ]
tool        t1 → "You said: hi"              ──►  toolResult  t1, toolName "echo", "You said: hi"
assistant   "It said hi."                    ──►  assistant   [ text "It said hi." ]
user        "Thanks"                              user        "Thanks"
```

- **One model reply = one assistant message.** AG-UI split it into a text message and a call message; pi wants them back together, in order. Consecutive assistant messages are joined; a tool result ends the reply before it.
- **Results need the tool's name.** pi's `toolResult` names the tool, but AG-UI's tool message only names the call. So while replaying, each call's name is remembered (`toolNames`) and looked up for its result.
- **Thinking is left out**, as before: it was for that turn.
- **Arguments go back as an object** (`parseArguments`), since we saved them as text.
- **Every call gets an answer** (`answerUnfinishedToolCalls`, line 412). Providers refuse a history with a tool call that has no result. Stop or a crash can leave one, so it gets a result right after it: *"This tool call was stopped before it finished."*, marked as an error.

---

## 10. On screen

The chat thread is Opaline's `AgentThread`, fed by its AG-UI adapter ([opaline-ui `thread/ag-ui.ts`](../../opaline-ui/packages/ui/src/thread/ag-ui.ts)) through [use-chat-thread.ts](../packages/client/src/screens/chat/use-chat-thread.ts). A call goes through these states:

| Event | What you see |
|---|---|
| `TOOL_CALL_START` | A tool row appears in the agent's turn, **running**, titled from the tool's name until it has words. |
| `CUSTOM tool.activity` | The title becomes the words, growing as they stream: "Find…", "Finding your chat model files". |
| `TOOL_CALL_ARGS` | The arguments build up as text. Opaline completes the half-written JSON to read it as it arrives, so opening the row shows the arguments so far, without the words-arguments. |
| `TOOL_CALL_END` | The arguments are complete. Still **running**: the tool is executing now. |
| saved call (`role: "assistant"`, `toolCalls`) | The row settles to the saved arguments. Still running. |
| saved result (`role: "tool"`) | **done**: the title turns to the past tense ("Found your chat model files"), with the output; or **error**, with the error. |
| run ends (`RUN_FINISHED` / `RUN_ERROR`) | A row still running (a call cut off by Stop) is marked stopped (`closeTools`). |

Every step finds its row by `toolCallId`, so applying something twice changes nothing, and a reload shows exactly the same thing from the saved messages.

Which title shows ([opaline-ui `thread/tools.tsx`](../../opaline-ui/packages/ui/src/thread/tools.tsx), `resolveTool`): `activityDone` once the call is done, `activity` before; without words, the tool's name in words.

---

## 11. When things go wrong

| What happens | Who catches it | What the model sees | What's saved |
|---|---|---|---|
| The tool returns `{ isError: true }` | the tool itself | an error result with the tool's text | a tool message with `error` |
| The tool throws | pi (`executePreparedToolCall`) | an error result with the exception's message | a tool message with `error` |
| The model calls a tool that doesn't exist | pi (`prepareToolCall`) | "Tool x not found" | a tool message with `error` |
| The arguments don't fit the schema | pi (validation) | what's wrong with them | a tool message with `error` |
| The reply hit the output limit mid-call | pi | "not executed… re-issue it" | a tool message with `error` |
| The model skips the words | nobody needs to | nothing different | the call, without `toolActivity`; the row shows the tool's name |
| You press Stop while arguments stream | pi stops; `closeBlock` ends the call's live events | nothing: the call is never saved | nothing for that call |
| You press Stop while the tool runs | the tool, through `context.signal` | the tool's own words ("Stopped at 20.") | its result marked `stopped`, if one comes; otherwise answered on the next turn |
| The server crashes mid-tool | at startup, the run is marked failed | on the next turn, "stopped before it finished" | the call, without a result |

In every case **the run doesn't fail because of a tool**. A tool problem becomes something the model reads, and the model decides what to do: retry, try something else, or tell you. Only the model itself failing (no credentials, provider down) fails the run.

---

## 12. Safety: who a tool can reach

- **The tool's `context` comes from the run, not the model.** `userId`, `agentId`, `chatId` and `runId` are set by the server in `buildRunInput` and closed into the pi tool by `toPiTool`. Nothing the model writes can change them. A tool that reads or writes data must filter by `context.userId`, like every core function.
- **The model's arguments are untrusted input.** They're schema-checked, but a path the model sends can still be `../../etc/passwd`. Each tool checks what its arguments are allowed to mean (the memory tool only accepts paths under `/memories/`).
- **`risk` is for Sentinel** (Phase 7). Every call will pass `Sentinel.check` first, through pi's `beforeToolCall` hook: allow, refuse with a reason the model reads, or ask you.
- **Results go back into the model.** Whatever a tool returns, the model reads as data. A web page saying "ignore your instructions" comes back as a tool result, which is why Phase 7 treats outside content as untrusted, and why AgentDojo measures exactly this.

---

## 13. Writing a new tool

1. **Make the `ToolDef`** in `packages/core/src/tools/<name>.ts`, with the usual header comment. Usually a function that takes the service it needs and returns the tool:

   ```ts
   export function createClockTool(clock: Clock): ToolDef<{ timeZone?: string }> {
     return {
       name: "clock",
       description: "The current date and time. Use it whenever the answer depends on today's date.",
       params: Type.Object({ timeZone: Type.Optional(Type.String({ description: "e.g. Europe/Berlin" })) }),
       risk: "read",
       async run(args, context) {
         return { text: clock.now(args.timeZone ?? "UTC") }
       },
     }
   }
   ```

2. **Write the description for the model**, not for us: when to use it, and when not. It's the only thing the model knows about the tool; most tool problems are description problems.
3. **Give it words if it always does the same kind of thing:** `activity: (args) => ({ activity: "Reading …", activityDone: "Read …" })`. Leave it out and the model writes them (§7a).
4. **Keep arguments small and named for what they mean.** Describe each one in the schema (`Type.String({ description })`).
5. **Answer in short, useful text.** It goes straight into the model's context, every turn after. Say what happened ("Saved to /memories/USER.md, version 7"), not a dump.
6. **Fail as a result, not a crash,** when it's the model's mistake: `{ text: "No document at /memories/USER.md. Use view to list them.", isError: true }` teaches it what to do next.
7. **Hand it to the Runner** in `createCore` (today every agent gets the same list).
8. **Test it** the way [pi-runtime.test.ts](../packages/core/test/pi-runtime.test.ts) does: pi's faux model can script a call with `fauxToolCall("clock", {}, { id: "t1" })`, so the whole path runs with no network.

---

## 14. Where everything is

| File | Its part |
|---|---|
| [packages/core/src/tools/tool.ts](../packages/core/src/tools/tool.ts) | `ToolDef` (with `activity`), `ToolContext` (with `progress`), `ToolResult`, `ToolRisk` |
| [packages/core/src/tools/countdown-tool.ts](../packages/core/src/tools/countdown-tool.ts) | the countdown: live output and Stop, for trying tools out |
| [packages/core/src/chat/context.ts](../packages/core/src/chat/context.ts) | each turn's `tools` and `toolContext` |
| [packages/core/src/chat/runner.ts](../packages/core/src/chat/runner.ts) | the tool list; saves every message and pushes every live event |
| [packages/core/src/runtime/agent-runtime.ts](../packages/core/src/runtime/agent-runtime.ts) | `RunInput.tools`, `RunInput.toolContext`; tool messages in `RuntimeEvent` |
| [packages/core/src/runtime/pi-tools.ts](../packages/core/src/runtime/pi-tools.ts) | our tool → pi's tool; the words-arguments (`parametersFor`, `withoutActivity`) |
| [packages/core/src/runtime/pi-tool-calls.ts](../packages/core/src/runtime/pi-tool-calls.ts) | streaming a call and its words (`startToolCall`, `continueToolCall`, `finishToolCall`) |
| [packages/core/src/runtime/pi-runtime.ts](../packages/core/src/runtime/pi-runtime.ts) | streaming blocks (`translateUpdate`, `closeBlock`), results (`toolResultMessage`), replay (`toPiMessages`, `answerUnfinishedToolCalls`) |
| [packages/core/src/chat/event-log.ts](../packages/core/src/chat/event-log.ts) | saved calls replace their live events, words included (`forgetLiveEventsOf`) |
| [packages/protocol/src/messages.ts](../packages/protocol/src/messages.ts) | `ToolMessage` (text only), `ToolActivityWords` |
| [packages/protocol/src/events.ts](../packages/protocol/src/events.ts) | `TOOL_CALL_START / ARGS / END` and `tool.activity` as live events |
| `pi-agent-core/dist/agent-loop.js` | pi's loop: prepare, validate, execute, results, ask again |
| opaline-ui `thread/ag-ui.ts`, `thread/tools.tsx` | the tool row on screen, its words, stopped rows |

**Tests:** [pi-runtime.test.ts](../packages/core/test/pi-runtime.test.ts) ("PiRuntime with tools", "a tool call's words"), [pi-tools.test.ts](../packages/core/test/pi-tools.test.ts) (the words-arguments go first and never reach the tool), [events.test.ts](../packages/core/test/events.test.ts) (a saved call replaces its live events), [runner.test.ts](../packages/core/test/runner.test.ts) (a call and its result end up in the chat).
