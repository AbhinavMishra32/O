/**
 * Talking to an agent:
 *
 *   #/agents/<id>                  a new chat: the first message creates it
 *   #/agents/<id>/chats/<chatId>   a chat, live
 *
 *   ┌────────────┬──────────────────────────────┐
 *   │ Agent name │                              │
 *   │ New chat   │   the thread (Opaline)       │
 *   │ chats…     │                              │
 *   │ Settings   │   composer                   │
 *   └────────────┴──────────────────────────────┘
 *
 * While the agent works with a browser open, a small live window of it sits
 * under the reply (5.7); clicking it opens it big.
 *
 * Uses:    screens/chat/use-chat-thread.ts, use-chats.ts, use-browser-view.ts,
 *          @opaline/ui/thread (AgentThread), @opaline/ui (BrowserWindow, Dialog)
 * Built:   3.6 · the live browser 5.7
 */
import { Alert, AlertDescription, BrowserWindow, cn, Dialog, DialogContent, DialogTitle } from "@opaline/ui"
import { AgentThread } from "@opaline/ui/thread"
import { Link, useNavigate, useParams } from "@tanstack/react-router"
import { useState } from "react"
import { useClient } from "../../lib/context.tsx"
import { useAgent } from "../agent/use-agent.ts"
import { useBrowserView } from "./use-browser-view.ts"
import { useChatThread } from "./use-chat-thread.ts"
import { useActiveRuns, useChats } from "./use-chats.ts"

export function ChatPage() {
  const params = useParams({ strict: false })
  const agentId = params.agentId ?? ""
  const chatId = params.chatId

  return (
    <div className="flex h-full min-h-0">
      <ChatList agentId={agentId} selectedChatId={chatId} />
      <div className="min-w-0 flex-1">
        {/* key: a different chat is a fresh thread, scroll and all. */}
        {chatId ? (
          <ChatThread key={chatId} agentId={agentId} chatId={chatId} />
        ) : (
          <NewChat agentId={agentId} />
        )}
      </div>
    </div>
  )
}

function ChatList({ agentId, selectedChatId }: { agentId: string; selectedChatId: string | undefined }) {
  const agent = useAgent(agentId)
  const chats = useChats(agentId)
  const activeRuns = useActiveRuns()

  const linkStyle =
    "block truncate rounded-md px-2 py-1.5 text-ui text-muted-foreground hover:bg-muted/60 hover:text-foreground"

  return (
    <aside className="flex w-60 shrink-0 flex-col gap-1 border-r border-border p-3">
      <p className="truncate px-2 pb-2 text-content font-semibold">{agent.data?.name ?? ""}</p>

      <Link
        to="/agents/$agentId"
        params={{ agentId }}
        className={cn(linkStyle, selectedChatId === undefined && "bg-muted text-foreground")}
      >
        New chat
      </Link>

      <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pt-2">
        {chats.data?.map((chat) => {
          let working = false
          for (const run of activeRuns.data ?? []) {
            if (run.chatId === chat.id && run.status === "running") {
              working = true
            }
          }

          return (
            <Link
              key={chat.id}
              to="/agents/$agentId/chats/$chatId"
              params={{ agentId, chatId: chat.id }}
              className={cn(linkStyle, chat.id === selectedChatId && "bg-muted text-foreground")}
            >
              {chat.title}
              {working && <span className="text-ui-sm text-muted-foreground"> · Working…</span>}
            </Link>
          )
        })}
      </nav>

      <Link to="/agents/$agentId/settings" params={{ agentId }} className={linkStyle}>
        Settings
      </Link>
    </aside>
  )
}

function ChatThread({ agentId, chatId }: { agentId: string; chatId: string }) {
  const chat = useChatThread(chatId)

  return (
    <AgentThread
      className="h-full"
      messages={chat.messages}
      onSend={(text) => chat.send(text)}
      onStop={chat.stop}
      footer={
        <>
          <LiveBrowser agentId={agentId} working={chat.working} />
          {chat.error && <ErrorNote message={chat.error} />}
        </>
      }
    />
  )
}

/**
 * The agent's browser while it works, in a small window under the reply
 * (like Hark's). Click it to watch it big. It's there only while the agent
 * is working and has a browser open.
 */
function LiveBrowser({ agentId, working }: { agentId: string; working: boolean }) {
  const frame = useBrowserView(agentId, working)
  const [big, setBig] = useState(false)

  if (frame === null) {
    return null
  }

  const src = `data:image/jpeg;base64,${frame.jpeg}`
  return (
    <>
      <BrowserWindow
        className="w-80"
        src={src}
        url={frame.url}
        width={frame.width}
        height={frame.height}
        live
        onClick={() => setBig(true)}
      />
      <Dialog open={big} onOpenChange={setBig}>
        <DialogContent className="sm:max-w-5xl">
          <DialogTitle>The agent's browser</DialogTitle>
          <BrowserWindow src={src} url={frame.url} width={frame.width} height={frame.height} live />
        </DialogContent>
      </Dialog>
    </>
  )
}

/** No chat yet: the first message creates one, then opens it. */
function NewChat({ agentId }: { agentId: string }) {
  const client = useClient()
  const navigate = useNavigate()
  const agent = useAgent(agentId)
  const [error, setError] = useState<string | null>(null)

  async function start(text: string) {
    setError(null)
    try {
      const chat = await client.createChat(agentId)
      await client.sendMessage(chat.id, text, crypto.randomUUID())
      navigate({ to: "/agents/$agentId/chats/$chatId", params: { agentId, chatId: chat.id } })
    } catch (startError) {
      if (startError instanceof Error) {
        setError(startError.message)
      } else {
        setError(String(startError))
      }
    }
  }

  let greeting = "Start a chat"
  if (agent.data) {
    greeting = `Ask ${agent.data.name} anything`
  }

  return (
    <AgentThread
      className="h-full"
      messages={[]}
      onSend={(text) => start(text)}
      empty={<p className="text-content-title font-semibold">{greeting}</p>}
      footer={error && <ErrorNote message={error} />}
    />
  )
}

function ErrorNote({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}
