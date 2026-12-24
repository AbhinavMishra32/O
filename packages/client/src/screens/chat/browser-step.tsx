/**
 * How the chat draws the browser tool's steps (Opaline's ToolDefinition):
 *
 *   the whole answer   one film of all of it, under its steps (BrowserScene.tsx)
 *   beside the words   what the call touched (Touches.tsx)
 *   opened             the code and what it printed, folded away
 *   folded             the last elements as a small stack, and "Browsed wikipedia.org and news.ycombinator.com"
 *
 *   <AgentThread tools={useChatTools(agentId, chatId)} … />
 *
 * Uses:    BrowserScene.tsx, Touches.tsx, film/page-files.ts, lib/agent-hue.ts, @app/ui/thread
 * Used by: ChatPage.tsx
 */
import type { BrowserTouch } from "@app/protocol"
import { CodeBlock, defineTools, type ToolPart, type ToolRegistry } from "@app/ui/thread"
import { ChevronRightIcon } from "lucide-react"
import { type ReactNode, useEffect, useMemo } from "react"
import { agentHue } from "../../lib/agent-hue.ts"
import { useClient } from "../../lib/context.tsx"
import { BrowserPeek, BrowserScene } from "./BrowserScene.tsx"
import { PageFiles } from "./film/page-files.ts"
import { Touches } from "./Touches.tsx"

export function useChatTools(agentId: string, chatId: string): ToolRegistry {
  const client = useClient()
  const files = useMemo(() => new PageFiles((piece) => client.filmPiece(chatId, piece)), [client, chatId])
  useEffect(() => () => files.close(), [files])
  return useMemo(() => {
    const hue = agentHue(agentId)
    return defineTools({
      browser: {
        // As the call is still being written its title is there before the server has given the step its words.
        title: ({ input }) => titleOf(input) || "Using the browser",
        subject: () => undefined,
        aside: ({ part }) => {
          const touches = touchesOf(part)
          return touches.length > 0 ? <Touches files={files} hue={hue} touches={touches} /> : undefined
        },
        scene: ({ parts, live }) => {
          const slides = parts.flatMap((part) =>
            touchesOf(part).map((touch) => ({ key: `${part.id}-${touch.id}`, part, touch })),
          )
          // Nothing touched (or an old chat, from before there were pictures): the steps, as they are.
          if (slides.length === 0) return undefined
          return <BrowserScene files={files} hue={hue} live={live} parts={parts} slides={slides} />
        },
        peek: (parts) => <BrowserPeek touches={parts.flatMap(touchesOf)} />,
        summary: browsed,
        render: ({ input, output }) => <BrowserPanel code={codeOf(input)} printed={output} />,
      },
    })
  }, [agentId, files])
}

function BrowserPanel({ code, printed }: { code: string; printed: unknown }) {
  return (
    <div className="flex min-w-0 flex-col">
      {code !== "" && (
        <Folded title="Code">
          <CodeBlock code={code} language="javascript" />
        </Folded>
      )}
      {typeof printed === "string" && printed.trim() !== "" && (
        <Folded title="What it read">
          <pre className="op-scroll max-h-72 overflow-auto px-3 pb-3 font-mono whitespace-pre text-muted-foreground">
            {printed}
          </pre>
        </Folded>
      )}
    </div>
  )
}

function Folded({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group/folded min-w-0 not-first:border-t not-first:border-border">
      <summary className="flex cursor-default list-none items-center gap-1 px-3 py-2 text-muted-foreground transition-colors select-none hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-3.5 transition-transform duration-150 group-open/folded:rotate-90" />
        {title}
      </summary>
      {children}
    </details>
  )
}

/** "browsed wikipedia.org and news.ycombinator.com": where it was, from what it touched. */
export function browsed(parts: ToolPart[]): string {
  const sites = new Set<string>()
  for (const touch of parts.flatMap(touchesOf)) {
    const site = touch.kind === "go" ? hostOf(touch.text ?? "") : touch.site
    if (site !== "") sites.add(site)
  }
  const [first, second, ...more] = sites
  if (first === undefined) return "used the browser"
  if (second === undefined) return `browsed ${first}`
  return more.length === 0
    ? `browsed ${first} and ${second}`
    : `browsed ${first} and ${more.length + 1} more sites`
}

function touchesOf(part: ToolPart): BrowserTouch[] {
  const shown = (part.shown ?? {}) as Record<string, unknown>
  // By number; the first chats that had them kept one list.
  const all = Array.isArray(shown.touches) ? shown.touches : Object.values(shown)
  return (all as BrowserTouch[])
    .filter((touch) => typeof touch?.id === "number")
    .sort((one, other) => one.id - other.id)
}

function titleOf(input: unknown): string {
  const title = (input as { title?: unknown } | undefined)?.title
  return typeof title === "string" ? title.trim() : ""
}

function codeOf(input: unknown): string {
  const code = (input as { code?: unknown } | undefined)?.code
  return typeof code === "string" ? code.trim() : ""
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return ""
  }
}
