"use client"

import { ChartService } from "@/lib/services/chart.service"
import { useOwnerAction } from "../data"
import { FormDialog } from "../ui"

export function DeleteChart({ chart, onClose, onDone }: { chart: { id: string; name: string }; onClose: () => void; onDone?: () => void }) {
  const remove = useOwnerAction(() => ChartService.deleteChart(chart.id), { done: `${chart.name} is deleted.`, onDone: onDone ?? onClose })
  return (
    <FormDialog
      open onClose={onClose} danger busy={remove.isPending} onSubmit={() => remove.mutate()} submit="Delete chart"
      title={`Delete ${chart.name}?`} description="Everybody in the workspace loses this chart. The dataset stays."
    />
  )
}
