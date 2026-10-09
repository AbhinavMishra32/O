# Brand & marketing

How O gets launched while it's built: YC-style product launches, not founder diaries. What we say, when, and how the launch videos get made.

**Status:** plan. Tool facts checked on 2026-10-09; prices are indicative and change often.

- [1. The story](#1-the-story)
- [2. Voice: launches, not diaries](#2-voice-launches-not-diaries)
- [3. Launch roadmap](#3-launch-roadmap)
- [4. LinkedIn playbook](#4-linkedin-playbook)
- [5. Video tools: what each one really is](#5-video-tools-what-each-one-really-is)
- [6. The video pipeline](#6-the-video-pipeline)
- [7. Visual identity](#7-visual-identity)
- [8. Not verified yet](#8-not-verified-yet)

---

## 1. The story

**O: personal agents that remember.**

The one-liner: *AI agents that know you, learn from their work, and act when something changes.*

What every launch sells, in order of weight:

1. **It remembers.** Tell it once and every agent knows. It knows what changed and when. You can see and fix everything it knows.
2. **It's proven.** Top results on public benchmarks (BEAM, LongMemEval, π-Bench, OSWorld, AgentDojo), against the best known systems, under one harness ([ROADMAP](../ROADMAP.md#aiming-for-state-of-the-art)).
3. **It acts.** It works on its own computer, reacts when something changes, and offers help before you ask.
4. **It's safe.** Nothing risky happens without your OK, and it can't be hijacked by what it reads.
5. **It's open.** The memory system ships as its own open-source repo.

**Audience:** people who'd use it, AI engineers who'd star the repo, and founders and hiring managers who see a product that ships and wins benchmarks.

**Brand assets needed before P1:**
- the name and a mark (O for now; it may change)
- a one-page site with the tagline, the launch video and a **waitlist**: every post points somewhere
- the launch video template (§6)

---

## 2. Voice: launches, not diaries

Posts read like a company shipping, the way YC launches do: **what it does for you, shown, then proven.** Not how it's built, not how the week went.

- **"We", product first.** "Introducing O", "O now remembers what changed", never "I've been working on…".
- **Benefit in the headline, proof right after.** The headline says what you get; the video shows it; a number backs it.
- **Short.** A headline, 3–5 lines, 3 bullets, a call to action. If it needs explaining, it's a doc, linked in the comments.
- **The video carries the post.** A cinematic 30–90 s product video: real UI, bold type, one idea.
- **Every post has a call to action:** join the waitlist, star the repo, try the benchmark.
- **Claims are exact.** "#1 on BEAM-10M" only when it's true under the rules in [ROADMAP](../ROADMAP.md#aiming-for-state-of-the-art); the conditions (model, judge, trials) go in the fine print on the chart and in the first comment. A bold claim that falls apart in the comments costs more than it earns.
- **Architecture and engineering stay out of the feed.** They live in the docs and the repo README, linked from comments.

**Post shape:**

```text
Headline: the product claim or the result (one line)
What it means for you (1–2 lines)
The launch video
→ three things you can now do
The proof: a number, with its comparison
Call to action (link in the first comment)
```

---

## 3. Launch roadmap

The posts are decided in **[posts.md](posts.md)**, with the text, the video and the timing of each.

The arc:

1. **Now:** introduce O (P1) and one feature drop (P2), then short sneak peeks while advanced memory is built (P3, Phase 11). Slice results stay internal.
2. **End of Phase 11: Memory Launch Week** (P4–P8). Five days, one launch a day, ending with the BEAM-10M result and the open-source memory repo. One concentrated week lands harder than months of drip.
3. **After:** the benchmark announcement (P9), then a launch per phase, each with its number: LongMemEval-V2 (P10), computers and OSWorld (P11), security and AgentDojo (P12), proactivity with π-Bench and Pare-Bench (P13), and our own benchmark (P14).

---

## 4. LinkedIn playbook

**Video specs** ([LinkedIn Help](https://www.linkedin.com/help/linkedin/answer/a548372)): 3 s to 15 min, up to 5 GB, MP4, aspect ratio from 1:2.4 to 2.4:1. Keep text and logos away from the edges.

| | What to do |
|---|---|
| Length | 30–90 s for feed posts |
| Aspect ratio | **4:5** for the feed; 16:9 for GitHub/YouTube; 9:16 optional |
| Captions | always: burned in, 1–2 lines, ~42 characters per line; also upload the `.srt` |
| First 3 seconds | it autoplays muted, so the point must be visible without sound: the number or the result on screen |
| Upload | natively, never a YouTube link |
| Links | in the first comment (common advice; the size of any penalty isn't verified) |
| Mix | alternate video and PDF carousels; studies disagree on which reaches further ([one](https://www.socialmediatoday.com/news/report-shows-document-posts-on-linkedin-see-more-engagement/816551/), [another](https://www.tryordinal.com/blog/carousel-posts)), so use both |
| Cadence | 2–3 posts a week, steady; steadiness beats bursts |

---

## 5. Video tools: what each one really is

### Higgsfield: mostly a reseller

You suspected right. Higgsfield's API ([docs](https://docs.higgsfield.ai/)) is mainly other companies' models (Kling, Seedance, Wan, MiniMax, LTX…, 84 entries) behind one key, billed per second from a prepaid balance ($5 minimum). REST, Python and TypeScript SDKs, webhooks.

What's **actually its own**:

- **Soul ID:** consistent characters, trained from 20–80 photos of one person
- **DoP:** cinematic camera-move presets (dolly-in, crash zoom…)
- **Marketing / Ads Studio** models

What it **doesn't** have in the API: Veo, Sora, Runway, Luma; and we found no upscaling or lipsync.

The **MCP server** (`mcp.higgsfield.ai/mcp`) is a different product: it uses your web-plan credits, not the API balance, and has ~40 workflow presets, including an "AI Motion Designer" that outputs editable After Effects projects.

**Katana** (announced 2026-10-08) is Higgsfield's video editor *inside Claude*, "powered by Claude Motion": upload a reference edit plus your own footage, type `/katana`, and it rebuilds the edit in several versions. Built for motion graphics and product-launch videos. It runs inside the Claude chat through the MCP, so it's a **hands-on tool, not something to automate**. Pricing and export formats aren't public yet.

### Claude Motion: motion graphics written as code

Launched by Anthropic on 2026-10-08 ([Claude on X](https://x.com/claudeai/status/2108271558170976743), [Reuters](https://www.ksl.com/article/51634141/anthropic-launches-dashboard-animation-tools-for-claude)). Type `/motion`, describe the animation, edit any word, number or timing, export an MP4. Claude writes it as code: **no video model**, so it's text, charts and shapes, not footage. **Team and Enterprise plans only**; no API.

### Other routes

| Route | What it is | Price (indicative) |
|---|---|---|
| [fal.ai](https://docs.fal.ai/model-apis/introduction) | one key for 600+ models **including Veo 3.1**; queue + webhooks; TypeScript client | Veo 3.1 Fast $0.10/s, Standard $0.20/s; Kling 3.0 from $0.112/s |
| Gemini API (Google) | Veo 3.1 directly | $0.40/s; Fast $0.10/s; Lite $0.05/s |
| Higgsfield API | the models above, plus Soul ID / DoP | Kling 3.0 $0.112/s; Seedance 2.0 $0.93/s |
| Sora | **shut down**: the Sora 2 API closed on 2026-09-24 | — |

### Code-driven video

| Tool | What it is | Fit |
|---|---|---|
| [Remotion](https://www.remotion.dev) | videos written as React components, rendered to MP4 | **best fit**: O's UI is React, so videos can use the real Opaline components. Free for individuals and companies of up to 3 people ([license](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)). Official agent skills: `npx skills add remotion-dev/skills`. |
| [HyperFrames](https://github.com/heygen-com/hyperframes) (HeyGen) | videos as plain HTML/CSS + GSAP, rendered through headless Chrome | Apache-2.0 fallback if we outgrow Remotion's free license |
| Motion Canvas / Revideo | — | Motion Canvas looks stale; Revideo follows a commercial editor now. Skip. |

### Screen recording

**Screen Studio** (Mac): automatic zoom on clicks, the most polished. It records the Electron app; browser-only recorders can't.

### The verdict

| Need | Use |
|---|---|
| The product scenes of every launch video: real UI, kinetic type, benchmark charts | **Remotion**, in our repo, scripted |
| Real product footage | **Screen Studio** recordings, composited in Remotion |
| Quick one-off chart or explainer clip | **Claude Motion**, only if you're on Team/Enterprise |
| The cinematic edit of a launch video: pacing, transitions, matching a reference launch video we like | **Higgsfield Katana** in Claude, on top of the Remotion scenes |
| Cinematic b-roll (the opening shot, a memory graph coming alive) | **fal.ai** (Veo 3.1 Fast or Kling 3.0), or Higgsfield's DoP camera presets |
| Higgsfield API | only if we need Soul ID or DoP presets; otherwise fal.ai covers more for the same price |
| Voiceover / music | ElevenLabs TTS; Eleven Music (commercial rights on paid tiers) |

**No fake people or fake testimonials.** Real UI, real numbers, cinematic motion: that's what reads as a serious launch.

---

## 6. The video pipeline

```text
 script.md ─► storyboard (scenes, durations, on-screen text)
     │
     ├─► Remotion compositions ── real Opaline components with scripted data
     │                            kinetic type: the headline, the three bullets
     │                            benchmark charts from results JSON (apps/evals)
     ├─► Screen Studio recordings of the app
     ├─► b-roll from fal.ai (a script; webhook → file)
     ├─► voiceover from ElevenLabs (from the script)
     ├─► captions from the script (burned in + .srt)
     ▼
 render: 4:5 (LinkedIn) + 16:9 (GitHub / YouTube), MP4 H.264, 30–90 s
     │
     ▼
 cinematic edit: Katana (pacing, transitions), Claude Motion for type
     │
     ▼
 post natively, link in the first comment
```

**Where it lives:** `apps/videos` *(new)*, a Remotion workspace in the monorepo, so videos import the same components and the same benchmark results as the app. Each video is a folder: `script.md`, its composition, its assets.

**Why charts come from the harness:** a benchmark chart rendered from the results file can't drift from the real number, and re-rendering after a new run is one command.

**Rough cost of one 60 s launch video:** Remotion and recordings are free; ~3 b-roll clips of 8 s with Veo 3.1 Fast ≈ $2.40; voiceover and music a few dollars. Most of the cost is time on the script.

---

## 7. Visual identity

Kept small until the name settles:

- **Opaline's look** (colors, type, radius) for every video and diagram: the product and the marketing look the same.
- **One template set** in `apps/videos`: hook, product scene, bullet scene, result chart, end card. Every launch reuses them.
- **Launch-video grammar:** a hook shot, the product in use, three bullets in big type, the number, the end card with the call to action. Every launch follows it, so they read as one brand.
- **Numbers big, conditions small but always visible** on every chart.

---

## 8. Not verified yet

- Katana's pricing, plan requirements, export formats, and whether it gets an API.
- An official Anthropic help page for Claude Motion (confirmed through Anthropic's X post and Reuters).
- The exact API field names for Higgsfield's DoP presets and Soul ID.
- Current fal.ai and Veo prices (third-party trackers).
- LinkedIn reach percentages (vertical video, link penalty, muted viewing): common advice, not published data.
