/**
 * Read and edit the agent's three files. Pick one with the switch at the top.
 *
 * Switching files is blocked while the open one has unsaved changes, so you
 * can't lose an edit by clicking away.
 */
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Segmented,
  Skeleton,
  Textarea,
} from "@opaline/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useClient } from "../../lib/context.tsx"
import type { AgentFileName } from "../../lib/types.ts"
import { useAgentFile } from "./use-agent.ts"

const FILES: { value: AgentFileName; label: string; description: string }[] = [
  { value: "SOUL.md", label: "SOUL.md", description: "Who the agent is and how it works." },
  { value: "USER.md", label: "USER.md", description: "What the agent knows about you." },
  { value: "MEMORY.md", label: "MEMORY.md", description: "What the agent has learned." },
]

export function FilesCard({ agentId }: { agentId: string }) {
  const [openFile, setOpenFile] = useState<AgentFileName>("SOUL.md")
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)

  const description = FILES.find((file) => file.value === openFile)?.description

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-4">
          <CardTitle>Files</CardTitle>
          <Segmented
            ariaLabel="File"
            options={FILES}
            value={openFile}
            onChange={setOpenFile}
            disabled={hasUnsavedChanges}
          />
        </div>
        <CardDescription>
          {description} The agent reads all three files at the start of every conversation.
        </CardDescription>
      </CardHeader>

      {/* key: a fresh editor for each file */}
      <FileEditor
        key={openFile}
        agentId={agentId}
        fileName={openFile}
        onUnsavedChangesChange={setHasUnsavedChanges}
      />
    </Card>
  )
}

function FileEditor({
  agentId,
  fileName,
  onUnsavedChangesChange,
}: {
  agentId: string
  fileName: AgentFileName
  onUnsavedChangesChange: (hasChanges: boolean) => void
}) {
  const client = useClient()
  const queryClient = useQueryClient()
  const file = useAgentFile(agentId, fileName)

  // What's in the text box. null = not edited yet, so show the saved text.
  const [draft, setDraft] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (content: string) => client.saveAgentFile(agentId, fileName, content),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agents", agentId, "files", fileName] })
      changeDraft(null)
    },
  })

  function changeDraft(text: string | null) {
    setDraft(text)
    onUnsavedChangesChange(text !== null && text !== file.data)
  }

  if (file.isPending) {
    return (
      <CardContent>
        <Skeleton className="h-64" />
      </CardContent>
    )
  }

  if (file.error) {
    return (
      <CardContent>
        <Alert variant="destructive">
          <AlertDescription>{file.error.message}</AlertDescription>
        </Alert>
      </CardContent>
    )
  }

  const text = draft ?? file.data
  const hasChanges = draft !== null && draft !== file.data

  return (
    <>
      <CardContent className="flex flex-col gap-3">
        <Textarea
          aria-label={fileName}
          value={text}
          onChange={(event) => changeDraft(event.target.value)}
          rows={16}
          spellCheck={false}
          className="font-mono text-source-sm"
        />
        {save.error && (
          <Alert variant="destructive">
            <AlertDescription>{save.error.message}</AlertDescription>
          </Alert>
        )}
      </CardContent>

      <CardFooter className="justify-end">
        {hasChanges && (
          <Button type="button" variant="ghost" onClick={() => changeDraft(null)}>
            Discard changes
          </Button>
        )}
        <Button type="button" disabled={!hasChanges || save.isPending} onClick={() => save.mutate(text)}>
          {save.isPending ? "Saving…" : `Save ${fileName}`}
        </Button>
      </CardFooter>
    </>
  )
}
