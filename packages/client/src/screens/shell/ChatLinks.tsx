/**
 * An agent's chats, newest first, each a link. In the sidebar on a computer,
 * in a sheet on a phone (screens/chat/ChatHeader.tsx).
 */
import { cn } from "@app/ui"
import { Link, useParams } from "@tanstack/react-router"
import { useChats, useIsWorking } from "../chat/use-chats.ts"
import { CURRENT, ROW } from "./row.ts"

export function ChatLinks({ agentId, roomy = false }: { agentId: string; roomy?: boolean }) {
  const chats = useChats(agentId)

  if (chats.data?.length === 0) {
    return <p className="px-2 py-1.5 text-ui-sm text-subtle">No chats yet</p>
  }
  return (
    <div className="flex flex-col gap-0.5">
      {chats.data?.map((chat) => (
        <ChatLink key={chat.id} agentId={agentId} chat={chat} roomy={roomy} />
      ))}
    </div>
  )
}

function ChatLink({
  agentId,
  chat,
  roomy,
}: {
  agentId: string
  chat: { id: string; title: string }
  roomy: boolean
}) {
  const selected = useParams({ strict: false }).chatId === chat.id
  const working = useIsWorking({ chatId: chat.id })
  return (
    <Link
      to="/agents/$agentId/chats/$chatId"
      params={{ agentId, chatId: chat.id }}
      title={chat.title}
      className={cn(ROW, roomy && "h-11 px-3", selected && CURRENT)}
    >
      <span className="min-w-0 flex-1 truncate">{chat.title}</span>
      {working && (
        <span
          role="img"
          aria-label="Working"
          className="size-1.5 shrink-0 animate-pulse rounded-full bg-success"
        />
      )}
    </Link>
  )
}
