import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardRow,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Skeleton,
} from "@opaline/ui"
import { ModelPicker, type ModelProvider, ProviderIcon } from "@opaline/ui/thread"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useMemo, useState } from "react"
import type { ModelInfo, ProviderInfo } from "../lib/client.ts"
import { useClient } from "../lib/context.tsx"
import { iconFor } from "../lib/provider-icon.ts"
import { Subscriptions } from "./Subscriptions.tsx"

export function Providers() {
  const client = useClient()
  const providers = useQuery({ queryKey: ["providers"], queryFn: client.providers })
  const [showAll, setShowAll] = useState(false)
  const [editing, setEditing] = useState<ProviderInfo | null>(null)

  const saved = new Map(providers.data?.saved.map((s) => [s.provider, s]))
  const all = providers.data?.providers.filter((p) => p.keyLabel) ?? []
  const visible = showAll ? all : all.filter((p) => p.featured || saved.has(p.id))

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
      <DefaultModel />

      <Subscriptions saved={saved} />

      <Card>
        <CardHeader>
          <CardTitle>Providers</CardTitle>
          <CardDescription>API keys are encrypted on the server. Agents never see them.</CardDescription>
        </CardHeader>
        {providers.isPending && (
          <div className="flex flex-col gap-2 px-4 pb-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        )}
        {providers.error && (
          <div className="px-4 pb-4">
            <Alert variant="destructive">
              <AlertDescription>{providers.error.message}</AlertDescription>
            </Alert>
          </div>
        )}
        <div>
          {visible.map((p) => {
            const credential = saved.get(p.id)
            return (
              <CardRow key={p.id}>
                <div className="flex min-w-0 items-center gap-3">
                  <ProviderIcon provider={iconFor(p.id)} className="size-4 shrink-0" />
                  <span className="truncate">{p.name}</span>
                  {credential && <Badge>{credential.hint}</Badge>}
                </div>
                <Button variant={credential ? "ghost" : "outline"} size="sm" onClick={() => setEditing(p)}>
                  {credential ? "Change" : "Add key"}
                </Button>
              </CardRow>
            )
          })}
        </div>
        {all.length > visible.length || showAll ? (
          <div className="px-2 py-2">
            <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show fewer" : `Show all ${all.length} providers`}
            </Button>
          </div>
        ) : null}
      </Card>

      <KeyDialog
        provider={editing}
        hasKey={editing ? saved.has(editing.id) : false}
        onClose={() => setEditing(null)}
      />
    </div>
  )
}

function KeyDialog({
  provider,
  hasKey,
  onClose,
}: {
  provider: ProviderInfo | null
  hasKey: boolean
  onClose: () => void
}) {
  const client = useClient()
  const queryClient = useQueryClient()
  const done = async () => {
    await queryClient.invalidateQueries()
    onClose()
  }
  const save = useMutation({
    mutationFn: (key: string) => client.saveKey(provider?.id ?? "", key),
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: () => client.removeKey(provider?.id ?? ""), onSuccess: done })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    save.mutate(String(new FormData(event.currentTarget).get("key") ?? ""))
  }

  const error = save.error ?? remove.error

  return (
    <Dialog
      open={provider !== null}
      onOpenChange={(open) => {
        if (!open) {
          save.reset()
          remove.reset()
          onClose()
        }
      }}
    >
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{provider?.name}</DialogTitle>
            <DialogDescription>
              {hasKey ? "Replace or remove the saved key." : `Paste your ${provider?.keyLabel ?? "API key"}.`}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="py-4">
            <Field>
              <FieldLabel htmlFor="key">{provider?.keyLabel ?? "API key"}</FieldLabel>
              <Input id="key" name="key" type="password" autoComplete="off" autoFocus required />
            </Field>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error.message}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
          <DialogFooter>
            {hasKey && (
              <Button
                type="button"
                variant="destructive"
                className="mr-auto"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Remove
              </Button>
            )}
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save key"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DefaultModel() {
  const client = useClient()
  const queryClient = useQueryClient()
  const models = useQuery({ queryKey: ["models"], queryFn: client.models })
  const settings = useQuery({ queryKey: ["settings"], queryFn: client.settings })
  const providers = useQuery({ queryKey: ["providers"], queryFn: client.providers })
  const setDefault = useMutation({
    mutationFn: (v: { provider: string; model: string }) => client.setDefaultModel(v.provider, v.model),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings"] }),
  })

  const groups = useMemo(
    () => groupModels(models.data?.models ?? [], providers.data?.providers ?? []),
    [models.data, providers.data],
  )
  // A saved default only counts while its provider still has a key; otherwise offer the first usable model.
  const saved = settings.data
  const savedIsUsable = groups.some(
    (g) => g.id === saved?.defaultProvider && g.models.some((m) => m.id === saved?.defaultModel),
  )
  const first = groups[0]?.models[0]
  const value =
    savedIsUsable && saved?.defaultProvider && saved.defaultModel
      ? { provider: saved.defaultProvider, model: saved.defaultModel }
      : first && groups[0]
        ? { provider: groups[0].id, model: first.id }
        : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Default model</CardTitle>
        <CardDescription>New agents start with this model. You can change it per agent.</CardDescription>
      </CardHeader>
      <CardRow>
        {value ? (
          <ModelPicker providers={groups} value={value} onValueChange={(v) => setDefault.mutate(v)} />
        ) : (
          <span className="text-ui text-muted-foreground">
            {models.isPending ? "Loading models…" : "Sign in or add a provider key to choose a model."}
          </span>
        )}
      </CardRow>
    </Card>
  )
}

function groupModels(models: ModelInfo[], providers: ProviderInfo[]): ModelProvider[] {
  const names = new Map(providers.map((p) => [p.id, p.name]))
  const byProvider = new Map<string, ModelProvider>()
  for (const m of models) {
    let group = byProvider.get(m.provider)
    if (!group) {
      const icon = iconFor(m.provider)
      group = {
        id: m.provider,
        name: names.get(m.provider) ?? m.provider,
        icon: ({ className }) => <ProviderIcon provider={icon} className={className} />,
        models: [],
      }
      byProvider.set(m.provider, group)
    }
    group.models.push({ id: m.id, name: m.name, reasoning: m.reasoning })
  }
  return [...byProvider.values()]
}
