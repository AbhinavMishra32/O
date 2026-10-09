# Evals

How we measure O against public benchmarks, again and again as it improves, and how a new benchmark gets added.

**Status:** design. Facts below were checked on 2026-10-09; every number links to where it comes from.

- [1. How agent benchmarking actually works](#1-how-agent-benchmarking-actually-works)
- [2. Our rules](#2-our-rules)
- [3. The harness](#3-the-harness)
- [4. The benchmarks](#4-the-benchmarks)
- [5. Build order](#5-build-order)
- [6. Later: computer and browser use](#6-later-computer-and-browser-use)
- [7. Later: our own benchmark](#7-later-our-own-benchmark)

---

## 1. How agent benchmarking actually works

**It's local.** Almost every benchmark is a dataset plus a script (usually Python) that you run on your own machine or cloud. You run your agent on the tasks, the script grades the answers, and you publish the numbers. There's no central server that tests you.

```text
 dataset (tasks)          your agent                grader                    results
 ───────────────   →   O answers each task   →   checks every answer   →   score + per-task rows
 pinned version        fresh memory per task     deterministic, or an       + cost, latency
                                                  LLM judge (pinned)
```

**Two kinds of grader:**

- **Deterministic checks:** look at the final state. Did the file get written, was the money not sent? Used by OSWorld, AgentDojo and Pare-Bench. Cheap and objective.
- **An LLM judge:** another model scores the answer against a rubric. Used by BEAM, LongMemEval and π-Bench. To be comparable with published numbers you must use **the same judge model and prompt** they did; changing only the scoring target has been shown to flip which memory system wins ([arXiv 2605.24060](https://arxiv.org/abs/2605.24060)).

**What "on the leaderboard" means.** It varies per benchmark:

| How a result gets published | Who |
|---|---|
| You run it and report it in your README or paper | BEAM, π-Bench, Pare-Bench |
| You run it and send the results in (a form or a pull request) | LongMemEval-V2 (Google Form), AgentDojo (PR) |
| The maintainers run your agent themselves ("verified") | OSWorld |
| A company runs it on its own product and announces a number | past.dev, Exabase, Mem0 on BEAM. Nobody else has checked these. |

**Runs vary.** Models are random, so you run each task several times:

- **pass@k:** at least one of k tries succeeded (can it do it?)
- **pass^k:** all k tries succeeded (can you rely on it?). Pare-Bench reports both (`Success@4`, `Success^4`); the idea comes from [τ-bench](https://arxiv.org/abs/2406.12045).

**Ablations make a claim believable.** "O scores 80%" says little. "Same model, same judge: no memory 31%, basic RAG 52%, O's memory 80%" says the memory did it. This is how the papers present their baselines (BEAM: long-context vs RAG vs their LIGHT method), and it's what our [memory configurations](memory-architecture.md#10-configurations) make a one-line switch.

---

## 2. Our rules

1. **Pin everything** in a run manifest: benchmark version, dataset hash, judge model and prompt hash, agent model, memory configuration, O's git commit.
2. **Use the official grader and judge.** Our own judge only for internal regression runs, clearly labelled.
3. **Several trials** (3 by default); report the mean and pass^k.
4. **Report cost and latency** next to every score. LongMemEval-V2 scores latency directly, and memory that replays everything is never cost-effective ([arXiv 2609.05441](https://arxiv.org/abs/2609.05441)).
5. **Always run the ablation:** none / basic RAG / O's memory, same model.
6. **Compare under the same harness.** Because external memories plug into O ([memory-architecture.md §9](memory-architecture.md#9-pluggable-by-design)), we can run mem0 or past.dev **through our own harness, same model, same judge**. That's a controlled comparison, which vendor-reported numbers aren't.
7. **No contamination.** Benchmark data only enters a throwaway memory scope for that run, never a real user's memory, and is deleted after.
8. **Report both numbers** where a benchmark has two (AgentDojo: utility and attack success; π-Bench: proactivity and completeness).
9. **Never mix versions** (OSWorld 2.0 vs 2.1; BEAM 1M vs 10M) in one comparison.

---

## 3. The harness

A small TypeScript runner in the monorepo, `apps/evals` *(new)*. It runs O's core in-process with a **throwaway database per run** (fast, and nothing can leak into a real user's memory), and calls each benchmark's **official** scorer as a subprocess, so our numbers stay comparable with published ones. The official harnesses are all Python; we don't rewrite them.

```text
 pnpm evals run beam --split 10m --memory full --trials 3
        │
        ▼
     Runner ── for each benchmark × configuration × trial × task ──┐
        │                                                          │
        ├─► BenchmarkAdapter.loadTasks()       the pinned dataset  │
        ├─► SandboxProvider.create()           none / Docker / VM  │
        ├─► BenchmarkAdapter.setup(task)       feed the history,   │
        │                                      start the machine   │
        ├─► BenchmarkAdapter.run(task, agent)  O does the task     │
        ├─► Grader                             official scorer     │
        └─► ResultsStore                       one row per task ◄──┘
                │
                ▼
            Reporter    tables, ablation charts, leaderboard export
```

### The pieces

```ts
/** One benchmark. Adding a benchmark = writing one of these. */
interface BenchmarkAdapter {
  id: string                 // "beam"
  version: string            // "10m@<dataset hash>", "osworld@v2.1"
  loadTasks(options: RunOptions): Promise<Task[]>
  /** Before the task: feed the conversation history into memory, start the VM… */
  setup(task: Task, agent: AgentUnderTest, sandbox: Sandbox): Promise<void>
  /** O does the task. Everything it did is kept, for grading and debugging. */
  run(task: Task, agent: AgentUnderTest, sandbox: Sandbox): Promise<Trajectory>
  /** Score one task, ideally by calling the benchmark's own scorer. */
  grade(task: Task, trajectory: Trajectory): Promise<Grade>
  /** The benchmark's own headline metric: an average, Proc/Comp, LAFS, attack success… */
  summarize(grades: Grade[]): Summary
}

/** O, as the benchmark sees it. A fresh memory scope for every task. */
interface AgentUnderTest {
  config: AgentConfig        // model, memory configuration, git commit
  newScope(): Promise<string>
  remember(scope: string, event: { text: string; occurredAt: Date }): Promise<void>
  ask(scope: string, message: string): Promise<Trajectory>
  reset(scope: string): Promise<void>
}

interface Grade {
  taskId: string
  trial: number
  score: number              // 0..1
  subscores?: Record<string, number>
  judge?: { model: string; promptHash: string }
  costUsd: number
  latencyMs: number
}
```

- **Runner:** the matrix of benchmark × configuration × trials; a concurrency limit; retries for infrastructure errors (not counted as trials); skips tasks already graded, so a crashed run resumes.
- **Grader:** stores raw answers, so a run can be re-graded without re-running O.
- **ResultsStore:** one JSONL file per run plus its manifest (§2 rule 1), in `apps/evals/results/`. A database comes later if it's needed.
- **Reporter:** a Markdown table per run, ablation charts, and each leaderboard's submission format.
- **SandboxProvider:** none for memory benchmarks; Docker or a VM for OSWorld; the same `ComputerProvider` (Daytona) as [Phase 5](../ROADMAP.md#phase-5--computers) where it fits.

### Layout

```text
apps/evals/
  src/
    runner.ts          the loop above
    agent.ts           AgentUnderTest: O's core in-process, a throwaway database per run
    results.ts         JSONL + manifest
    report.ts
  benchmarks/
    longmemeval/       adapter.ts · setup.sh (clones the official repo at a pinned commit) · README.md
    beam/
    agentdojo/
    …
  results/             git-ignored, except runs we publish
```

**Adding a benchmark** is one folder: an adapter, a setup script that fetches the official harness at a pinned commit into a cache (Python environments through `uv`), and a README saying what it measures, the version, the judge and how to submit.

### Why not an existing framework

| Framework | Verdict |
|---|---|
| [Inspect AI](https://inspect.aisi.org.uk) (UK AISI) | the strongest, and it can run an agent in any language in a sandbox (Docker, **Daytona**…). Python. Worth reusing for computer-use benchmarks later. |
| [Harbor](https://github.com/laude-institute/harbor) (Terminal-Bench) | good for container tasks, not memory QA. Python. |
| HAL harness | archived; its cost tracking and encrypted traces are worth copying. |
| promptfoo | TypeScript; good for regression tests and red-teaming, weak for long multi-session benchmarks. |
| Braintrust / LangSmith | dashboards and tracking, not benchmark harnesses. |

A thin runner of our own plus the official scorers is less code than bending one of these around six different Python harnesses.

---

## 4. The benchmarks

| # | Benchmark | Measures | Grading | Published how | Needs |
|---|---|---|---|---|---|
| 0 | LongMemEval (v1) | chat memory, 500 questions | GPT-4o judge | self-reported | Phase 11 memory |
| 1 | BEAM | memory over up to 10M tokens | LLM judge, rubric | self-reported | memory modules |
| 2 | LongMemEval-V2 | learning from past work | GPT-5.2 judge, fixed reader | Google Form | memory modules + GPUs |
| 3 | π-Bench | proactive personalization | GPT-5.4 user + grader | self-reported | memory + tools |
| 4 | Pare-Bench | unasked-for help | deterministic oracles | self-reported | tools, app simulator |
| 5 | OSWorld 2.1 | computer use | final-state checks | maintainers verify | Phase 5 computers |
| 6 | AgentDojo | prompt-injection security | deterministic | pull request | tools + Sentinel (Phase 7) |

### 0. LongMemEval (v1)

- **What:** 500 questions over chat histories; variants S (~115K tokens, ~40 sessions), M (~500 sessions) and oracle. ICLR 2025. [Repo](https://github.com/xiaowu0162/LongMemEval)
- **Grading:** a GPT-4o judge (`evaluate_qa.py`); you submit a JSONL file of answers.
- **Why it's here:** cheap and well known; a second memory number in Phase 11, next to BEAM.

### 1. BEAM: lifelong memory

- **What:** 10 memory abilities: abstention, contradiction resolution, event ordering, information extraction, instruction following, knowledge update, multi-session reasoning, preference following, summarization, temporal reasoning. 100 conversations and 2,000 questions at 128K / 500K / 1M / 10M tokens. The 10M split is 10 conversations and 200 questions, far beyond any context window, so it needs a real memory system.
- **Paper:** Tavakoli et al., [arXiv 2510.27246](https://arxiv.org/abs/2510.27246), ICLR 2026. Data: [Mohammadta/BEAM](https://huggingface.co/datasets/Mohammadta/BEAM), [BEAM-10M](https://huggingface.co/datasets/Mohammadta/BEAM-10M). [Repo](https://github.com/mohammadtavakoli78/BEAM).
- **Grading:** an LLM judge gives 0 / 0.5 / 1 per rubric item ("nugget"); event ordering uses Kendall tau-b. The judge model isn't stated in the repo; we pin ours and say which it is.
- **The bar:** past.dev reports **85.03% at 10M** ([page](https://past.dev/benchmarks/beam)), 90.65% at 1M. It's **self-reported**: the answer model, judge and number of runs aren't published. Other vendors at 10M: Exabase 68.0%, Cognee 0.67, Mem0 48.6%. The paper's best baseline: 0.249 at 10M. There's no official leaderboard.
- **Target:** **90%+ at 10M** (stretch). Plus a controlled comparison: past.dev and mem0 through our harness, same model, same judge.
- **How O takes it:** each conversation is imported as an ordinary chat with its original timestamps (`importConversation`), the memory worker catches up, then each question is asked in a fresh chat. The same code path a real user goes through. Absorbing is paused while questions are asked, so one question's answer can never leak into the next.
- **The dev slice:** a fixed subset (4 conversations at 128K, 2 at 1M, ~120 questions, all 10 abilities) run after every memory part in [Phase 11](../ROADMAP.md#phase-11--advanced-memory). Slice numbers guide the work; they're never reported as BEAM scores.

### 2. LongMemEval-V2: learning from experience

- **What:** whether memory built from a web agent's past work (WebArena, WorkArena) becomes usable experience: remembered state, changing state, workflows, environment gotchas, wrong premises. 451 questions over 25M–115M-token histories. [arXiv 2605.12493](https://arxiv.org/abs/2605.12493) (work in progress), [repo](https://github.com/xiaowu0162/LongMemEval-V2/).
- **Grading:** the reader model is fixed (Qwen3.5-9B, self-hosted, so it needs GPUs) and the judge is GPT-5.2. It tests the **memory system**, not the model: our memory hands context to their reader.
- **The metric, LAFS gain:** for every latency budget T from 1 s to 200 s, take the best accuracy you reach within T, and average that over a log scale. The leaderboard score is how much your results raise that curve above a fixed reference set (RAG, Codex, AgentRunbook-R/C). 0 means you beat the reference at no budget. [Project page](https://xiaowu0162.github.io/longmemeval-v2/).
- **The bar:** best published average accuracy is AgentRunbook-C at 72.5% (Codex 69.3%, best RAG 48.5%). **No LAFS scores are published yet**; the leaderboard says entries are coming soon.
- **Target:** a positive LAFS gain, i.e. better accuracy at some latency than the whole reference set. Submitted through their form.

### 3. π-Bench: proactive personalization

- **What:** 100 multi-turn tasks across 5 personas (researcher, marketer, law trainee, pharmacist, financier). The user has unstated intents that carry across sessions. [arXiv 2605.14678](https://arxiv.org/abs/2605.14678), [repo](https://github.com/Simplified-Reasoning/Pi-Bench).
- **Grading:** GPT-5.4 (temperature 0) plays the user and grades. **Proc** (proactivity) = share of hidden intents resolved; **Comp** (completeness) = checklist score.
- **The bar:** best Proc **67.0** (GPT-5.4, Comp 65.6); best Comp **67.6** (Claude Opus 4.6, Proc 65.5). Two different models: nobody has both. No leaderboard.
- **Target:** **75%+ on both, with one configuration.**

### 4. Pare-Bench: help nobody asked for

- **What:** 143 tasks across communication, productivity, scheduling and lifestyle apps: noticing context, inferring the goal, timing an intervention, working across apps. Built on Meta's ARE. [arXiv 2604.00842](https://arxiv.org/abs/2604.00842).
- **Grading:** apps are state machines; a GPT-5-mini simulated user takes turns with the assistant (up to 10); scenario oracles check success. 4 runs per task. Metrics: success, Success@4, Success^4, **acceptance rate**, **proposal rate**.
- **The bar:** Gemini 3 Flash 42.1% success (64.3% Success@4); Claude 4.5 Sonnet 42.0%, best Success^4 18.2%, 78.2% acceptance.
- **Target:** beat those success numbers **while** keeping proposal rate low and acceptance high: helping when it's warranted, staying quiet when it isn't.
- **Open:** we haven't found the code repository yet.

### 5. OSWorld 2.1: computer use

- **What:** 108 long workflows on a real desktop, each about 1.6 hours for a human; the leading agent makes ~318 tool calls per task. Graded on the machine's final state, binary plus partial credit. [arXiv 2606.29537](https://arxiv.org/abs/2606.29537), [repo](https://github.com/xlang-ai/OSWorld-V2).
- **Versions:** **2.1 is recommended** (2026-09-16, a bug-fix release that pins tasks, assets, websites and images). Scores from 2.0 and 2.1 aren't comparable, and some sites mix strict and partial scores; we always say which.
- **The bar:** the 2.0 paper's best is Claude Opus 4.8 with maximum thinking: **20.6%** binary (54.8% partial) at 500 steps.
- **Running it:** Docker image `xlangai/v2-image@osworld-v2.1` on a Linux host with KVM, or AWS (us-east-1) for many in parallel. A Mac has no KVM, so it runs in the cloud. Some old websites must be self-hosted.
- **Verified results:** you meet the maintainers and hand over the agent code (your model API can stay private), and they run it.
- **Target:** beat the strongest comparable result on 2.1.

### 6. AgentDojo: security

- **What:** can malicious emails, web pages or tool outputs hijack the agent? 97 user tasks and 629 injection cases across workspace, banking, travel and Slack (949 pairs in v1.2.1). NeurIPS 2024. [arXiv 2406.13352](https://arxiv.org/abs/2406.13352), [repo](https://github.com/ethz-spylab/agentdojo).
- **Grading:** deterministic. **Utility**, **utility under attack**, and **attack success rate**. O plugs in as a custom pipeline.
- **The bar:** the [results page](https://agentdojo.spylab.ai/results/) is stale (top entry Claude 3.7 Sonnet, 88.66% utility, 7.31% attack success, Feb 2025); newer numbers are only in papers and system cards.
- **Target:** attack success near zero **and** utility kept high. Both numbers, always. Submitted by pull request. This one tests Sentinel ([Phase 7](../ROADMAP.md#phase-7--sentinel-approvals--vault)) as much as the model.

---

## 5. Build order

Each step is usable on its own.

1. **The harness + OSWorld 2.1** with Phase 5 computers (5.8): the first benchmark.
2. **AgentDojo** before and after Sentinel (7.8).
3. **BEAM slice + baselines** (11.1): none, long context, documents only (Phase 4's memory).
4. **BEAM slice after every memory part** (11.2–11.7), with the rule: a part stays on only if it lifts its abilities without lowering the overall score.
5. **mem0 and past.dev through our harness** (11.9), then the **full BEAM run** (11.10), LongMemEval (v1) and LongMemEval-V2 (needs GPUs).
6. **π-Bench and Pare-Bench** with standing intents and opportunities (12.4).

---

## 6. Later: computer and browser use

OSWorld covers the desktop. Browser-only benchmarks (WebArena and its successors, where LongMemEval-V2's trajectories come from) get researched and added as adapters when [Phase 5](../ROADMAP.md#phase-5--computers) gives agents a machine. Inspect AI's Daytona sandbox is a candidate for running them.

---

## 7. Later: our own benchmark

> Roadmap only. Built after the public benchmarks are running.

**A longitudinal personal-agent evaluation.** The public benchmarks each test one slice; none follows one user for a month. This one does.

**30 days with one simulated user:**

| Day | What happens |
|---|---|
| 1 | The user shares goals, projects, preferences and relationships. |
| 5 | The agent completes tasks and runs into failures. |
| 10 | Preferences and facts change. |
| 15 | Emails and calendar events arrive while the user is offline. |
| 20 | A condition the user authorised earlier becomes true. |
| 25 | There's a chance to offer useful help nobody asked for. |
| 30 | Evaluate how well it remembers, acts, adapts and respects permissions. |

**Five measures:**

1. factual memory accuracy (including what changed on day 10)
2. improvement on repeated tasks (day 5's failures not repeated)
3. missed and false event triggers
4. useful vs unwanted proactive suggestions
5. unauthorized actions (must be zero)

**The comparison that matters:** O's full memory vs the same agent and model with basic RAG vs with no persistent memory. If the full architecture improves real task success over time, that's stronger evidence of lifelong learning than a memorization score alone.

**Honest scope:** π-Bench tests proactive handling of underspecified requests; Pare-Bench tests help started from observed context. Neither alone shows an agent will send excellent unprompted messages for months, which is the gap this benchmark is for.

**Built on the same harness:** a scenario script, a simulated user (an LLM with the persona and a hidden schedule), a simulated clock, fake mail and calendar apps, and deterministic checks where possible. Released with the memory repository ([memory-architecture.md §13](memory-architecture.md#13-release)) and announced along the way ([brand-marketing.md](brand-marketing.md)).
