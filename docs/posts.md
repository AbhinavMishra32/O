# Posts

The launches, decided: when each goes out, what it says, and the video it carries. YC-style: product first, shown, then proven. The voice and the video pipeline are in [brand-marketing.md](brand-marketing.md); the benchmark targets in [ROADMAP.md](../ROADMAP.md#aiming-for-state-of-the-art).

Numbers in `[brackets]` come from real runs only. A launch whose number isn't real yet doesn't go out.

## The plan

| # | Goes out | Launch | Video | Ready? |
|---|---|---|---|---|
| P1 | when the site + waitlist are up | **Introducing O** | 60 s launch video | ✅ text |
| P2 | a week after P1 | **Close it mid-reply. It keeps going.** | 20 s product clip | ✅ text (Phase 3 is done) |
| P3 | every 2–3 weeks during Phase 11 | **Sneak peeks** | 10–15 s clips | as features land |
| P4 | Launch Week, day 1 | **O remembers you** | 45 s | after 11.8 |
| P5 | day 2 | **O remembers what happened** | 30 s | after 11.8 |
| P6 | day 3 | **O knows what changed** | 45 s | after 11.8 |
| P7 | day 4 | **O learns while you sleep** | 30 s | after 11.8 |
| P8 | day 5 | **The best memory on BEAM-10M. Now open source.** | 90 s, the big one | after 11.10 |
| P9 | 1–2 weeks after Launch Week | **We're building a 30-day benchmark for personal agents** | 30 s | ✅ text |
| P10 | Phase 11 | **#1 on LongMemEval-V2** | 30 s | when it's true |
| P11 | Phase 5 | **O agents get their own computer** | 60 s | after 5.8 |
| P12 | Phase 7 | **Agents that can't be hijacked** | 45 s | after 7.8 |
| P13 | Phase 12 | **O acts before you ask** | 60 s | after 12.4 |
| P14 | after Phase 12 | **Introducing `[benchmark name]`** | 60 s | when built |

**Why a Launch Week:** five launches in five days, each building on the last, ending with the number and the open-source drop. It lands harder than months of one-off posts, and it gives Phase 11 a finish line.

---

## P1: Introducing O

**Video (60 s):** cold open on a cinematic shot (fal / Higgsfield) → the O mark → product in use: a chat streaming with thinking, the Memory page, agents side by side → three bullets in big type → "Measured on public benchmarks. Every number published." → end card: waitlist.
**First comment:** the waitlist link.

> Introducing O: personal AI agents that remember you.
>
> Most assistants start from zero every conversation. O's agents build up an understanding of you, your work and your world, and get better at helping the longer you use them.
>
> → Tell it once. Every one of your agents knows.
> → It keeps working when you close the app.
> → Nothing risky happens without your OK.
>
> We'll prove every part of it on public benchmarks, and publish every number.
>
> Join the waitlist (link in the comments).

---

## P2: Close it mid-reply. It keeps going.

**Video (20 s):** desktop app and a browser side by side. Ask something hard; the reply streams in both. Quit the desktop app mid-sentence. Reopen it: the reply is still writing, in sync. Stop it from the browser; both stop.
**First comment:** the waitlist link.

> Close O mid-reply. Open it again. It's still writing.
>
> Your agent's work doesn't live in a window. Every reply keeps going on the server, shows up live wherever you're signed in, and is never lost or repeated.
>
> → Watch the same reply on every device, live
> → Close the app, the work continues
> → Stop it from anywhere

---

## P3: Sneak peeks

Short clips while Phase 11 is built, one line each, no explanation. They build anticipation for Launch Week without giving away the numbers.

- The Memory page filling in as you chat. *"It's paying attention."*
- Correcting a fact; the old one greys out into history. *"It knows what used to be true."*
- A second agent already knowing your preference. *"Tell one. They all know."*
- A dark screen, a counter running up to 10,000,000 tokens. *"Soon."*

---

## Memory Launch Week (P4–P8)

Goes out when 11.10's full BEAM run is done. One launch a day, Monday to Friday, all pointing to the waitlist (and on Friday, the repo).

### P4, day 1: O remembers you

**Video (45 s):** tell an agent "I prefer short answers, and I'm vegetarian". Switch to a different agent days later: it answers short, suggests a vegetarian place. Open the Memory page: facts, preferences, goals, each with "why?" showing the conversation it came from. Delete one; it's gone everywhere.

> O remembers you.
>
> Tell one agent something once. All your agents know it, from then on.
>
> → Facts, preferences and goals, kept apart from guesses
> → See why it believes anything, down to the conversation it came from
> → Edit or delete anything, and it's gone everywhere
>
> Memory Launch Week, day 1 of 5.

### P5, day 2: O remembers what happened

**Video (30 s):** "What happened with the deployment last week?" → a clear answer: what was tried, what failed, what fixed it. Then the agent avoiding the same mistake today.

> O remembers what happened.
>
> Not just facts: experiences. What you worked on, what was tried, what failed, and what finally worked.
>
> → "What did we try last time?" gets a real answer
> → Mistakes don't get repeated
> → Every memory links back to what actually happened
>
> Memory Launch Week, day 2 of 5.

### P6, day 3: O knows what changed

**Video (45 s):** a timeline animation: "Applied" → "Interviewing" → "Offer received". The graph lights up; old facts dim into history instead of disappearing. Ask "where am I interviewing now?" and "where was I interviewing in March?": both answered.

> O knows what changed.
>
> Your life isn't static, and your agent's memory shouldn't be either. When something changes, O updates what's true now and keeps what used to be true as history.
>
> → Always knows the current state
> → Can answer "what was true back then?"
> → Never confuses the old with the new
>
> On BEAM's knowledge-update questions: `[x]%` (plain search: `[y]%`).
>
> Memory Launch Week, day 3 of 5.

### P7, day 4: O learns while you sleep

**Video (30 s):** night, the app closed. A soft animation of memories merging, a stale fact flagged, a lesson turning into a skill. Morning: the agent does yesterday's task faster.

> O learns while you sleep.
>
> In the background, O goes over what happened: it merges what it's seen, notices what's out of date, and turns lessons from wins and failures into skills.
>
> → Memory that gets cleaner over time, not messier
> → Lessons from yesterday, used today
> → Every change versioned and reversible
>
> Memory Launch Week, day 4 of 5. Tomorrow: the numbers.

### P8, day 5: The best memory on BEAM-10M. Now open source.

**Video (90 s):** opens on the number, huge. Ten million tokens visualised as a wall of conversation. The four days recapped in four seconds each. The comparison chart: O vs past.dev vs mem0, same model, same judge, conditions in the fine print. "And it's open source." The repo. End card: star it.
**First comment:** the repo, the results and how to rerun them.

> The best memory on BEAM-10M. Now open source.
>
> `[x]%` on BEAM at 10 million tokens (ICLR 2026): questions about conversations far too long for any context window.
>
> Same model, same judge, same questions:
> O: `[x]%`
> past.dev: `[y]%`
> mem0: `[z]%`
>
> Today we're open-sourcing `[repo name]`, the memory system behind O:
> → Use all of it, or just the parts you need
> → Swap in another memory system through the same interface
> → Every result above, reproducible
>
> Star it (link in the comments).

*If O isn't ahead on the day, the headline becomes "`[x]%` on BEAM-10M. Now open source." The launch still goes out; the claim matches the number.*

---

## P9: We're building a 30-day benchmark

**Video (30 s):** a calendar flipping through 30 days, one event per beat: goals on day 1, failures on day 5, a change on day 10, emails while offline on day 15, a trigger on day 20, a chance to help on day 25, the verdict on day 30.

> Personal agents get tested on single conversations. They get used for months.
>
> So we're building the first benchmark that follows a personal agent for 30 days:
>
> → Does it remember, even after things change?
> → Does it get better at what it does again and again?
> → Does it act when it should, stay quiet when it shouldn't, and never without permission?
>
> Open source. If you build agents or agent memory and want yours in the first results, message us.

---

## P10–P14: later launches

Same shape: the claim, the video, three bullets, the number, the call to action.

- **P10 #1 on LongMemEval-V2:** "O learns from experience": the gotchas, the workflows, the quirks of each app, remembered. The LAFS gain, where O sits on the leaderboard.
- **P11 O agents get their own computer:** an agent building something on its own machine, live; the same sandbox on a cloud computer or your own Mac. The OSWorld 2.1 result, version and metric stated.
- **P12 Agents that can't be hijacked:** a poisoned email tries to make the agent send money; it's stopped. Nothing risky without your OK, approved from any device. AgentDojo: attack success `[x]%`, with the task success it keeps `[y]%`.
- **P13 O acts before you ask:** "tell me when a company I applied to makes an offer", then the offer arrives and the agent's on it. A useful idea offered at the right moment. π-Bench and Pare-Bench results.
- **P14 Introducing `[benchmark name]`:** the 30-day benchmark, released, with the first results: O with full memory vs basic search vs no memory, and anyone who joined.
