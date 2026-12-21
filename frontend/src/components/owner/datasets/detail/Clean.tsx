"use client"

import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { Checkbox } from "@/components/ui/checkbox"
import api from "@/lib/api"
import { errorText, useOwnerAction } from "../../data"
import { plural } from "../../format"
import { Empty, FormDialog, Panel, PrimaryButton } from "../../ui"
import type { DatasetDetails } from "./dataset"

interface Fix { column: string; operation: string; value?: string | number; reason?: string }

function inWords({ operation, column, value }: Fix) {
  switch (operation) {
    case "fill_null": return `Fill empty cells in ${column} with "${value}"`
    case "drop_null_rows": return `Remove rows where ${column} is empty`
    case "drop_duplicates": return "Remove rows that are there twice"
    case "to_uppercase": return `Write ${column} in capital letters`
    case "trim_whitespace": return `Remove spaces around the text in ${column}`
    default: return `${operation}: ${column}`
  }
}

export function Clean({ dataset }: { dataset: DatasetDetails }) {
  const [skipped, setSkipped] = useState<number[]>([])
  const [asking, setAsking] = useState(false)
  const path = `/tenant-datasets/${dataset.id}/cleaning`
  const search = useMutation({
    mutationFn: async () => (await api.post<{ data: Fix[] }>(`${path}/suggestions`)).data.data,
    onMutate: () => setSkipped([]),
  })
  const fixes = search.data
  const chosen = fixes?.filter((_, index) => !skipped.includes(index)) ?? []
  const apply = useOwnerAction(() => api.post(`${path}/apply`, { operations: chosen }), {
    done: "The data is cleaned.", onDone: () => { setAsking(false); search.reset() },
  })
  const toggle = (index: number) => setSkipped((now) => (now.includes(index) ? now.filter((one) => one !== index) : [...now, index]))

  return (
    <Panel
      title="Clean the data" description="AI looks for empty cells, double rows and untidy text. Nothing changes until you choose the fixes."
      actions={<PrimaryButton disabled={search.isPending} onClick={() => search.mutate()}>{search.isPending ? "AI is reading…" : "Look for problems"}</PrimaryButton>}
    >
      {search.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{errorText(search.error)}</p>}
      {fixes && !fixes.length && <Empty title="No problems found" />}
      {!!fixes?.length && (
        <div className="space-y-4">
          <ul className="divide-y divide-border border border-border text-sm">
            {fixes.map((fix, index) => (
              <li key={index}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/50">
                  <Checkbox className="mt-0.5 accent-emerald-700" checked={!skipped.includes(index)} onCheckedChange={() => toggle(index)} />
                  <span className="min-w-0">
                    <span className="block wrap-break-word font-medium text-foreground">{inWords(fix)}</span>
                    {fix.reason && <span className="block wrap-break-word text-muted-foreground">{fix.reason}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <PrimaryButton disabled={!chosen.length} onClick={() => setAsking(true)}>Apply {plural(chosen.length, "fix", "fixes")}</PrimaryButton>
        </div>
      )}
      {asking && (
        <FormDialog
          open onClose={() => setAsking(false)} busy={apply.isPending} onSubmit={() => apply.mutate()} submit="Change the data"
          title={`Apply ${plural(chosen.length, "fix", "fixes")} to ${dataset.name}?`}
          description="This changes the stored file. To go back, you have to upload the original file again."
        />
      )}
    </Panel>
  )
}
