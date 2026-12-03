import { questionExchange } from "./question-exchange"
import { inferTool, type ToolKind } from "./tools"
import type { MessagePart, ToolPart, ToolRegistry } from "./types"

/** A row of a turn: one part. Thinking always has rows of its own, never inside a tool's. */
export type PartRow = {
  part: MessagePart
}

/** A tool that asks the person something, by its name. */
export function isAskTool(name: string): boolean {
  return inferTool(name).kind === "ask"
}

/**
 * Whether a part is one of the turn's outcomes rather than a step toward it —
 * an answered question. Outcomes are drawn as cards below the fold, and as
 * ordinary rows inside it.
 */
export function isOutcome(part: MessagePart): boolean {
  if (part.type === "question") return part.status === "answered"
  if (part.type === "tool" && part.status === "done" && isAskTool(part.name)) {
    return questionExchange(part.input, part.output).some((item) => item.answer.trim().length > 0)
  }
  return false
}

/* "Preparing read file" only says what the wait is for, and only while it is
   the wait: anything after it means the wait is over. */
function isPreparation(part: MessagePart, next: MessagePart | undefined): boolean {
  if (part.type !== "status" || next === undefined) return false
  const text = part.text.trim()
  if (next.type === "tool" && text === `Preparing ${next.name.replace(/[_-]/g, " ")}`) return true
  return /^Preparing [a-z0-9 ]+$/.test(text) || text === "Preparing the next action"
}

/**
 * Rows, in the order everything happened. Shared by the live turn and one
 * read back from storage, so the two fold identically.
 *
 * - Thinking interrupted only by more thinking is one thought: consecutive
 *   settled reasoning blocks are joined. A thought is always its own row,
 *   before the call it led to, never folded into that call's panel.
 * - "Preparing <tool>" statuses go once the wait they describe is over.
 */
export function groupParts(parts: readonly MessagePart[]): PartRow[] {
  const grouped: PartRow[] = []
  for (const [index, part] of parts.entries()) {
    if (isPreparation(part, parts[index + 1])) continue
    const held = grouped.at(-1)?.part
    if (part.type === "reasoning" && !part.streaming && held?.type === "reasoning" && !held.streaming) {
      grouped[grouped.length - 1] = {
        part: {
          ...held,
          /* A blank line: a heading is only a heading at the start of a line. */
          text: `${held.text}\n\n${part.text}`.trim(),
          ...(held.endedAt !== undefined || part.endedAt !== undefined ? { endedAt: Math.max(held.endedAt ?? 0, part.endedAt ?? 0) } : {}),
        },
      }
      continue
    }
    grouped.push({ part })
  }
  return grouped
}

/** What a turn's work is drawn as: a row on its own, or a run of steps that belong together. */
export type TurnBlock = { type: "row"; row: PartRow } | { type: "activity"; id: string; rows: PartRow[] }

/**
 * What belongs together, the way Codex tells it: what the agent says splits
 * the work, and everything it does between two things it says is one activity.
 *
 *   says "I'll look it up"      row
 *   search, open, think, read   activity   → "Searched the web, read 3 files"
 *   says "Found it"             row
 *   run, run                    activity   → "Ran 2 commands"
 *
 * A thought on the way to a call is part of that activity, not a line that
 * splits it. A thought with no steps around it is a row. So is anything with
 * a card of its own: a question, an error.
 */
export function groupActivity(rows: readonly PartRow[]): TurnBlock[] {
  const blocks: TurnBlock[] = []
  let run: PartRow[] = []
  const close = () => {
    if (run.some((row) => row.part.type === "tool")) {
      blocks.push({ type: "activity", id: run[0]!.part.id, rows: run })
    } else {
      blocks.push(...run.map((row): TurnBlock => ({ type: "row", row })))
    }
    run = []
  }
  for (const row of rows) {
    if (isStep(row.part)) {
      run.push(row)
      continue
    }
    close()
    blocks.push({ type: "row", row })
  }
  close()
  return blocks
}

function isStep(part: MessagePart): boolean {
  if (part.type === "tool") return !isAskTool(part.name)
  return part.type === "reasoning" || part.type === "status" || (part.type === "custom" && part.inline === true)
}

/** Part of an activity: rows as they are, or a run of one tool's calls that the tool draws as one (its `scene`). */
export type ActivityPiece = { type: "rows"; rows: PartRow[] } | { type: "scene"; tool: string; rows: PartRow[] }

/** An activity, with the runs that a tool draws as one thing set apart. A thought between two of its calls is inside. */
export function splitScenes(rows: readonly PartRow[], tools: ToolRegistry): ActivityPiece[] {
  const pieces: ActivityPiece[] = []
  for (const row of rows) {
    const last = pieces.at(-1)
    const { part } = row
    if (part.type === "tool" && tools[part.name]?.scene) {
      if (last?.type === "scene" && last.tool === part.name) last.rows.push(row)
      else pieces.push({ type: "scene", tool: part.name, rows: [row] })
    } else if (last && (last.type === "rows" || part.type !== "tool")) {
      last.rows.push(row)
    } else {
      pieces.push({ type: "rows", rows: [row] })
    }
  }
  return pieces
}

/** Whether a failed step was made good: the same tool worked later in the same activity. */
export function isRecovered(rows: readonly PartRow[], index: number): boolean {
  const failed = rows[index]?.part
  if (failed?.type !== "tool" || failed.status !== "error") return false
  return rows.slice(index + 1).some(({ part }) => part.type === "tool" && part.name === failed.name && part.status === "done")
}

/** An activity in one line: "Searched the web, read 3 files, ran a command". */
export function summarizeActivity(rows: readonly PartRow[], tools: ToolRegistry): string {
  const byKind = new Map<string, { kind: ToolKind; calls: ToolPart[] }>()
  for (const { part } of rows) {
    if (part.type !== "tool") continue
    const { kind } = inferTool(part.name)
    // Tools with nothing in common but having no kind are told apart by name.
    const key = tools[part.name]?.summary || kind === "other" ? part.name : kind
    const group = byKind.get(key) ?? { kind, calls: [] }
    group.calls.push(part)
    byKind.set(key, group)
  }
  const phrases = [...byKind.values()].map(({ kind, calls }) => tools[calls[0]!.name]?.summary?.(calls) ?? phraseFor(kind, calls))
  const line = phrases.join(", ")
  return line.charAt(0).toUpperCase() + line.slice(1)
}

function phraseFor(kind: ToolKind, calls: ToolPart[]): string {
  const count = calls.length
  const some = (one: string, many: string) => (count === 1 ? one : `${count} ${many}`)
  switch (kind) {
    case "web-search":
      return "searched the web"
    case "browser":
      return "used the browser"
    case "fetch":
      return `read ${some("a page", "pages")}`
    case "read":
      return `read ${some("a file", "files")}`
    case "list":
      return "listed files"
    case "search":
      return "searched files"
    case "write":
    case "edit":
      return `edited ${some("a file", "files")}`
    case "run":
      return `ran ${some("a command", "commands")}`
    case "check":
      return `ran ${some("a check", "checks")}`
    case "code":
      return "ran code"
    case "memory":
      return "used its memory"
    case "plan":
      return "made a plan"
    default:
      return `used ${inferNameOf(calls[0]!)}${count === 1 ? "" : ` ${count} times`}`
  }
}

function inferNameOf(part: ToolPart): string {
  return part.name.replace(/[_-]/g, " ")
}
