"use client"

import { memo } from "react"
import { GripVertical } from "lucide-react"
import { cn } from "@/lib/utils"
import { Markdown } from "../Markdown"
import { Empty, QuietButton } from "../ui"
import { Visual } from "../visual/Visual"
import { kindOf, type Part } from "./parts"

/** One part of the dashboard. `height` is the room for its content. */
export const PartCard = memo(function PartCard({ part, height, editing, movable, chosen, onChoose }: {
  part: Part
  height: number
  editing: boolean
  movable: boolean
  chosen: boolean
  onChoose: (id: string) => void
}) {
  const kind = kindOf(part)
  return (
    <section aria-label={part.title} className={cn("flex h-full min-w-0 flex-col border bg-card", chosen ? "border-emerald-700 dark:border-emerald-500" : "border-border")}>
      <div className="flex h-11 shrink-0 items-center gap-2 px-4">
        <div className={cn("flex min-w-0 flex-1 items-center gap-1.5", editing && movable && "part-handle cursor-move")}>
          {editing && movable && <GripVertical className="-ml-1.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}
          <h2 className="truncate text-sm font-semibold text-foreground">{part.title}</h2>
        </div>
        {editing && <QuietButton size="sm" aria-label={`Change ${part.title}`} aria-pressed={chosen} onClick={() => onChoose(part.id)}>Change</QuietButton>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-4">
        {kind ? <Visual kind={kind} choice={part.config} height={height} />
          : part.config.text ? <Markdown>{part.config.text}</Markdown>
          : <Empty title="No text yet" />}
      </div>
    </section>
  )
})
