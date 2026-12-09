/**
 * An ordinary page: a pane that scrolls, with its name at the top.
 *
 *   <Page title="Memory" description="What…" actions={<Button>…</Button>}>…</Page>
 *
 *   back    a way back above the name (a link)
 *   width   how wide the content gets: "narrow" for settings, "wide" for lists
 */
import { cn } from "@app/ui"
import type { ReactNode } from "react"
import { Pane } from "./Pane.tsx"

/** The content is 640 or 944 wide; the rest is the space around it. */
const WIDTHS = { narrow: "max-w-[45rem]", wide: "max-w-[64rem]" }

export function Page({
  title,
  description,
  actions,
  back,
  width = "narrow",
  children,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  back?: ReactNode
  width?: keyof typeof WIDTHS
  children: ReactNode
}) {
  return (
    <Pane>
      <div className="op-scroll page-scroll min-h-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            "mx-auto flex w-full flex-col gap-6 px-4 pt-5 pb-10 md:px-10 md:pt-10 md:pb-16",
            WIDTHS[width],
          )}
        >
          <header className={cn("flex flex-col gap-2", width === "narrow" && "md:px-4")}>
            {back}
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <h1 className="text-xl font-medium text-balance max-md:text-2xl max-md:font-semibold">
                  {title}
                </h1>
                {description && (
                  <p className="max-w-[60ch] text-ui text-pretty text-muted-foreground">{description}</p>
                )}
              </div>
              {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
            </div>
          </header>
          {children}
        </div>
      </div>
    </Pane>
  )
}
