/**
 * An agent's turn, drawn: the work folded under "Worked for…", the turn's
 * outcomes, then the reply with its footer (copy, rating, time).
 *
 * `AssistantMessage` is what `ThreadMessages` draws for every assistant
 * message; `MessageParts` draws any run of parts on its own, for hosts that
 * compose a turn themselves. Everything here renders the message it is given
 * and reports actions through `ThreadEvents` — the same component draws a turn
 * live and read back from storage, so a turn looks the same after it lands.
 */
import * as React from "react"
import { AnimatePresence, motion } from "motion/react"
import { Check, Copy, ThumbsDown, ThumbsUp } from "lucide-react"
import { cn } from "../lib/utils"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../components/collapsible"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../components/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/tooltip"
import { sameEntries, useThreadConfig } from "./config"
import { useThreadEvents, type ThreadEvents } from "./events"
import { WorkFold } from "./fold"
import { groupActivity, groupParts, isOutcome, isRecovered, type PartRow, summarizeActivity } from "./group"
import { Markdown } from "./markdown"
import { MESSAGE_ACTION_ROW, MessageAction, MessageActionButton } from "./MessageActions"
import { formatQuestionAnswers, questionExchange } from "./question-exchange"
import { QuestionCard } from "./questions"
import { ReferenceCards } from "./references"
import { ACTIVITY_ROW, CARD_GAP, Caret, ErrorCard, FINAL_GAP, PROSE_GAP, ReasoningStep, ROW_GLYPH, StatusStep, StepRow, ToolStep, WaitingLine } from "./steps"
import { Exchanges } from "./tool-views"
import { IconDot } from "./threadIcons"
import { resolveTool } from "./tools"
import { clockTime } from "./user-message"
import type { AssistantMessage as AssistantMessageData, MessagePart, QuestionPart, ToolPart, ToolRegistry } from "./types"

export { SystemMessage } from "./system"
export { UserMessage, AttachmentThumbnail, clockTime } from "./user-message"
export { ThreadEventsProvider, useThreadEvents, type ThreadEvents } from "./events"

/* ---- Turn anatomy ------------------------------------------------------------ */

/**
 * Where the work ends and the reply begins. Explicit when the host says so
 * (`replyFrom`); otherwise the trailing run of text — the agent narrating
 * between calls is work, and only what it says after its last call is the
 * answer.
 */
export function splitTurn(message: AssistantMessageData): { work: MessagePart[]; reply: MessagePart[] } {
  const { parts } = message
  let from = message.replyFrom
  if (from === undefined) {
    // Agents often answer, then record something: a settled step or a result card after the
    // last words. Once the turn is over, those ride with the reply instead of hiding it in the fold.
    let end = parts.length
    if (message.status !== "streaming") while (end > 0 && settlesAfterReply(parts[end - 1]!)) end -= 1
    from = end
    while (from > 0 && parts[from - 1]!.type === "text") from -= 1
    if (from === end) from = parts.length
    if (from === 0 && parts.length > 0) return { work: [], reply: parts }
  }
  return { work: parts.slice(0, from), reply: parts.slice(from) }
}

/** A part that may follow the reply's text without reopening the work: a finished step, a card. */
function settlesAfterReply(part: MessagePart): boolean {
  if (part.type === "tool") return part.status !== "running"
  if (part.type === "custom") return !part.inline
  return false
}

/** A question part drawn as the ask-the-user row it stands for, so it sits on the thread with the other steps. */
export function questionAsTool(part: QuestionPart, cancelled = "Not answered"): ToolPart {
  return {
    type: "tool",
    id: part.id,
    name: "ask_user",
    status: part.status === "pending" ? "running" : "done",
    input: { questions: part.questions },
    ...(part.status === "answered" ? { output: formatQuestionAnswers(part.questions, part.answers ?? []) } : {}),
    ...(part.status === "cancelled" ? { detail: cancelled } : {}),
  }
}

function inlineQuestion(part: MessagePart | undefined, events: ThreadEvents): boolean {
  return part?.type === "question" && part.status === "pending" && events.questionPlacement === "inline" && Boolean(events.onAnswer)
}

function onGutter(part: MessagePart | undefined, events: ThreadEvents): boolean {
  if (part?.type === "question") return !inlineQuestion(part, events)
  return part?.type === "tool" || part?.type === "status" || (part?.type === "custom" && part.inline === true)
}

function isCard(part: MessagePart | undefined, events: ThreadEvents): boolean {
  return part?.type === "error" || (part?.type === "custom" && !part.inline) || inlineQuestion(part, events)
}

/**
 * A turn in the order it happened: what the agent says, and between that the
 * runs of steps that belong together (`groupActivity`). Prose claims its room
 * from both sides, cards get theirs once, and the steps of one run sit
 * touching so the rail can go through them.
 */
export function MessageParts({ parts, streaming = false }: { parts: MessagePart[]; streaming?: boolean }) {
  const events = useThreadEvents()
  const blocks = React.useMemo(() => groupActivity(groupParts(parts)), [parts])
  const activities = blocks.filter((block) => block.type === "activity").length
  return (
    <>
      {blocks.map((block, index) => {
        const last = index === blocks.length - 1
        const previous = blocks[index - 1]
        const part = block.type === "row" ? block.row.part : undefined
        const before = previous?.type === "row" ? previous.row.part : undefined
        const linked = onGutter(part, events) && onGutter(before, events)
        const next = blocks[index + 1]
        const continues = onGutter(part, events) && next?.type === "row" && onGutter(next.row.part, events)
        const prose = part?.type === "text" || before?.type === "text"
        const gap = index === 0 || linked ? undefined : prose ? PROSE_GAP : CARD_GAP
        return (
          <div className="min-w-0" key={block.type === "row" ? block.row.part.id : block.id} {...(gap ? { style: { marginTop: gap } } : {})}>
            {block.type === "row" ? (
              <PartView continues={continues} last={last} row={block.row} streaming={streaming} />
            ) : (
              <Activity folds={activities > 1} live={streaming && last} rows={block.rows} />
            )}
          </div>
        )
      })}
    </>
  )
}

/**
 * A run of steps that belong together. While it goes on, its steps are in
 * view; once the agent has moved on, it folds into one line that says what it
 * came to ("Searched the web, read 3 files"), a click from the steps again.
 * The only activity of its turn doesn't fold: the turn's own fold holds it.
 */
function Activity({ rows, live, folds }: { rows: PartRow[]; live: boolean; folds: boolean }) {
  const config = useThreadConfig()
  const [picked, setPicked] = React.useState<boolean>()
  const calls = rows.filter((row) => row.part.type === "tool")
  const headed = folds && !live && calls.length > 1
  const open = !headed || (picked ?? false)
  const first = calls[0]!.part as ToolPart
  const Icon = resolveTool(first, config.tools).icon

  return (
    <Collapsible onOpenChange={setPicked} open={open}>
      {headed && (
        <CollapsibleTrigger className={ACTIVITY_ROW}>
          <span className={cn(ROW_GLYPH, "-ml-1 mr-0.5 text-[var(--transcript-step-mark)]")}>
            <Icon className="size-4" />
          </span>
          <span className="min-w-0 truncate">{summarizeActivity(rows, config.tools)}</span>
          {!open && <Peek parts={toolParts(rows)} />}
          <Caret open={open} standing />
        </CollapsibleTrigger>
      )}
      <CollapsibleContent gap={headed ? 4 : 0}>
        <div className={cn("min-w-0", headed && "pl-7")}>
          <Steps live={live} rows={rows} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Steps on their rail, one row each. */
function Steps({ rows, live }: { rows: PartRow[]; live: boolean }) {
  return (
    <>
      {rows.map((row, index) => (
        <PartView
          continues={index < rows.length - 1}
          inActivity
          key={row.part.id}
          last={index === rows.length - 1}
          recovered={isRecovered(rows, index)}
          row={row}
          streaming={live}
        />
      ))}
    </>
  )
}

function toolParts(rows: readonly PartRow[]): ToolPart[] {
  return rows.flatMap(({ part }) => (part.type === "tool" ? [part] : []))
}

/** Work at a glance, beside the line it's folded into: whatever the first tool that has a `peek` shows of its calls. */
function Peek({ parts }: { parts: readonly MessagePart[] }) {
  const { tools } = useThreadConfig()
  const calls = parts.filter((part) => part.type === "tool")
  const name = calls.find((part) => tools[part.name]?.peek)?.name
  if (name === undefined) return null
  return <>{tools[name]?.peek?.(calls.filter((part) => part.name === name))}</>
}

/** One grouped row of a turn, drawn by its part's type. */
const PartView = React.memo(function PartView({
  row,
  continues,
  last,
  streaming: live,
  inActivity = false,
  recovered = false,
}: {
  row: PartRow
  continues: boolean
  last: boolean
  streaming: boolean
  /** One of a run of steps. */
  inActivity?: boolean
  recovered?: boolean
}) {
  const config = useThreadConfig()
  const events = useThreadEvents()
  const { part } = row
  switch (part.type) {
    case "text":
      return config.renderMarkdown ? config.renderMarkdown(part.text, { streaming: live && last }) : <Markdown source={part.text} streaming={live && last} />
    case "reasoning":
      return <ReasoningStep continues={continues} inActivity={inActivity} part={part} />
    case "tool":
      return <ToolStep continues={continues} part={part} recovered={recovered} />
    case "question":
      if (inlineQuestion(part, events)) {
        return <QuestionCard interactive part={part} {...(events.onAnswer ? { onAnswer: events.onAnswer } : {})} {...(events.onCancelQuestion ? { onCancel: events.onCancelQuestion } : {})} />
      }
      return <ToolStep continues={continues} part={questionAsTool(part, config.labels.questionCancelled)} />
    case "status":
      return <StatusStep continues={continues} part={part} />
    case "error":
      return <ErrorCard part={part} />
    case "custom": {
      const drawn = config.renderPart?.(part) ?? null
      return part.inline ? (
        <StepRow continues={continues} mark={<IconDot />} markKey="custom">
          {drawn}
        </StepRow>
      ) : (
        <>{drawn}</>
      )
    }
  }
}, samePart)

/** A turn is grouped anew at every word; the parts that didn't change are the same, and stay as they're drawn. */
function samePart(one: { row: PartRow }, other: { row: PartRow }): boolean {
  return one.row.part === other.row.part && sameEntries({ ...one, row: null }, { ...other, row: null })
}

/**
 * The turn's outcomes — answered questions — drawn as cards below the fold,
 * where they stay in view once the work folds away.
 */
export function Outcomes({ parts }: { parts: MessagePart[] }) {
  return (
    <>
      {parts.map((part, index) => {
        const exchanges = part.type === "question" ? null : part.type === "tool" ? questionExchange(part.input, part.output) : []
        return (
          <div className="min-w-0" key={part.id} style={index > 0 ? { marginTop: CARD_GAP } : undefined}>
            {part.type === "question" ? <QuestionCard part={part} /> : exchanges && exchanges.length > 0 ? <Exchanges exchanges={exchanges} /> : null}
          </div>
        )
      })}
    </>
  )
}

/** How long the fold takes to shut itself when the reply starts; the reply waits for it. */
const FOLD_CLOSE_MS = 900

/**
 * The end of the work and the start of the answer are two events, and drawn at
 * once they blur. So the fold collapses into "Worked for" first, and only then
 * does the reply start writing.
 */
function useReplyReady(replyStartedAt: number | undefined, folds: boolean, live: boolean): boolean {
  const { reduced } = useThreadConfig()
  const wait = folds && live && !reduced
  const [ready, setReady] = React.useState(!wait || replyStartedAt !== undefined && Date.now() - replyStartedAt > FOLD_CLOSE_MS)
  React.useEffect(() => {
    if (!wait) {
      setReady(true)
      return
    }
    if (replyStartedAt === undefined) {
      setReady(false)
      return
    }
    const timer = window.setTimeout(() => setReady(true), Math.max(0, replyStartedAt + FOLD_CLOSE_MS - Date.now()))
    return () => window.clearTimeout(timer)
  }, [replyStartedAt, wait])
  return ready
}

function isLive(part: MessagePart): boolean {
  return (
    (part.type === "tool" && part.status === "running") ||
    (part.type === "reasoning" && Boolean(part.streaming)) ||
    (part.type === "question" && part.status === "pending")
  )
}

/** Longer than this, or more than one paragraph, and it's the answer. */
const A_FEW_WORDS = 320

function aFewWords(parts: readonly MessagePart[]): boolean {
  const text = parts.map((part) => (part.type === "text" ? part.text : "")).join("\n\n").trim()
  return parts.every((part) => part.type === "text") && text.length <= A_FEW_WORDS && !text.includes("\n\n")
}

/** The turn's calls to each tool that draws all of them as one thing (its `scene`). */
function scenesOf(parts: readonly MessagePart[], tools: ToolRegistry): { tool: string; parts: ToolPart[] }[] {
  const scenes = new Map<string, ToolPart[]>()
  for (const part of parts) {
    if (part.type !== "tool" || !tools[part.name]?.scene) continue
    scenes.set(part.name, [...(scenes.get(part.name) ?? []), part])
  }
  return [...scenes].map(([tool, calls]) => ({ tool, parts: calls }))
}

/**
 * An agent's turn: the work, folded, then what a tool draws of all its calls
 * (its `scene`: one for the whole turn, that stays put), then the answer.
 *
 * The same component draws a turn live and read back from storage, so a turn
 * looks the same after it lands as it did while it ran.
 */
export const AssistantMessage = React.memo(function AssistantMessage({ message, latest = false }: { message: AssistantMessageData; latest?: boolean }) {
  const config = useThreadConfig()
  const events = useThreadEvents()
  const live = message.status === "streaming"
  const scenes = scenesOf(message.parts, config.tools)
  const split = splitTurn(message)
  /* With a scene in it, a few words between two calls are still work: were they
     taken for the answer, the work would shut and open again at every one. */
  const talking = live && scenes.length > 0 && message.replyFrom === undefined && aFewWords(split.reply)
  const { work, reply } = talking ? { work: message.parts, reply: [] } : split
  const outcomes = config.fold === "none" ? [] : work.filter(isOutcome)
  const deferred = (message.deferredSteps ?? 0) > 0 && Boolean(events.onLoadWork)
  const replyText = reply.filter((part) => part.type === "text").map((part) => part.text).join("\n\n")

  /* The reply's start, observed when the host does not report it. */
  const observed = React.useRef<number | undefined>(undefined)
  if (live && reply.length > 0 && observed.current === undefined) observed.current = Date.now()
  if (live && reply.length === 0) observed.current = undefined
  const replyStartedAt = talking ? undefined : (message.replyStartedAt ?? (live ? observed.current : undefined))

  const waiting = live && replyStartedAt === undefined && !work.some(isLive)
  const shows = waiting || work.length > 0 || deferred
  const ready = useReplyReady(replyStartedAt, work.length > 0 && config.fold !== "none", live)
  /* Decided once: a reply shorter than its entrance would otherwise lose the
     animation halfway and stay faded. */
  const [arrival] = React.useState(() =>
    live && !config.reduced ? { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { type: "spring" as const, visualDuration: 0.45, bounce: 0 } } : {},
  )

  const steps = (
    <>
      <MessageParts parts={work} streaming={live} />
      {/* Whenever nothing else is live: a turn is mostly gaps between a
          sentence and the next call, and a slow turn must not look dead. */}
      <AnimatePresence initial={false} mode="popLayout">
        {waiting && (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            exit={config.reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
            initial={config.reduced ? false : { opacity: 0, y: 6 }}
            key="waiting"
            transition={config.reduced ? { duration: 0 } : { type: "spring", visualDuration: 0.35, bounce: 0 }}
          >
            <WaitingLine opening={message.parts.length === 0} />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )

  return (
    <motion.div className="group/reply min-w-0" data-role="assistant" {...arrival}>
      {shows &&
        (config.fold === "none" ? (
          steps
        ) : (
          <WorkFold
            connected={work.length > 0 || replyStartedAt !== undefined}
            live={live}
            peek={<Peek parts={work} />}
            mode={config.fold ?? "auto"}
            {...(deferred ? { bodyLoaded: false, onOpen: () => events.onLoadWork?.(message.id) } : {})}
            {...(message.startedAt !== undefined ? { startedAt: message.startedAt } : {})}
            {...(replyStartedAt !== undefined ? { replyStartedAt } : {})}
            {...(message.durationMs !== undefined ? { durationMs: message.durationMs } : {})}
          >
            {steps}
          </WorkFold>
        ))}
      {scenes.map(({ tool, parts }) => {
        const scene = config.tools[tool]?.scene?.({ parts, live: live && reply.length === 0 })
        return (
          scene && (
            <div className="min-w-0" key={tool} style={{ marginTop: PROSE_GAP }}>
              {scene}
            </div>
          )
        )
      })}
      {outcomes.length > 0 && (
        <div className="min-w-0" style={{ marginTop: PROSE_GAP }}>
          <Outcomes parts={outcomes} />
        </div>
      )}
      {ready && reply.length > 0 && (
        <div className="min-w-0 pb-2" style={shows ? { marginTop: FINAL_GAP } : undefined}>
          <MessageParts parts={reply} streaming={live} />
          {!live && replyText.trim() && <ReferenceCards source={replyText} />}
          {!live && replyText.trim() && <ReplyFooter latest={latest} message={message} text={replyText} />}
        </div>
      )}
    </motion.div>
  )
})

/**
 * Actions belong to the answer, never to the work. The newest reply keeps them
 * on screen; older ones show them on hover, which suits a transcript being
 * scrolled back through. A rated reply keeps its footer — the verdict is part
 * of what the message now says.
 */
function ReplyFooter({ message, text, latest }: { message: AssistantMessageData; text: string; latest: boolean }) {
  const { labels } = useThreadConfig()
  const events = useThreadEvents()
  const [copied, setCopied] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  /* The verdict is the message's own: the thread keeps no copy of it. A host
     that wants the thumb lit on the click updates `rating` in the same tick. */
  const verdict = message.rating ?? null
  React.useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = () => {
    if (events.onCopy) {
      events.onCopy(text, message.id)
      setFailed(false)
      setCopied(true)
      return
    }
    const write = navigator.clipboard?.writeText(text)
    if (!write) return setFailed(true)
    void write.then(
      () => {
        setFailed(false)
        setCopied(true)
      },
      () => setFailed(true),
    )
  }
  /* Clicking the lit verdict takes it back: a judgement you cannot withdraw is one people stop making. */
  const rate = (next: "good" | "bad") => {
    const value = verdict === next ? null : next
    events.onRate?.(message.id, value)
  }
  const held = latest || verdict !== null

  return (
    <div className={cn(MESSAGE_ACTION_ROW, "mt-4 transition-opacity focus-within:opacity-100 group-hover/reply:opacity-100", held ? "opacity-100" : "opacity-0")}>
      <MessageAction label={failed ? labels.copyFailed : copied ? labels.copied : labels.copy} onClick={copy}>
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      </MessageAction>
      {events.onRate && (
        <DropdownMenu>
          <Tooltip delayDuration={0}>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <MessageActionButton active={verdict !== null} aria-label={labels.rate}>
                  {verdict === "bad" ? <ThumbsDown aria-hidden /> : <ThumbsUp aria-hidden />}
                </MessageActionButton>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>{verdict ? labels.rated(verdict === "good" ? labels.rateGood : labels.rateBad) : labels.rate}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" className="min-w-[10rem]">
            {(["good", "bad"] as const).map((value) => {
              const Icon = value === "good" ? ThumbsUp : ThumbsDown
              return (
                <DropdownMenuItem className={cn(verdict === value && "text-foreground [&_svg]:fill-current")} key={value} onSelect={() => rate(value)}>
                  <Icon aria-hidden />
                  {value === "good" ? labels.rateGood : labels.rateBad}
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {events.renderActions?.(message)}
      {message.createdAt !== undefined && (
        <time className="ml-1.5 opacity-0 transition-opacity group-hover/reply:opacity-100" dateTime={new Date(message.createdAt).toISOString()}>
          {clockTime(message.createdAt)}
        </time>
      )}
    </div>
  )
}
