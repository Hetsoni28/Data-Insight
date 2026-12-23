"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useCan, useHome } from "../access"
import { useOwnerData } from "../data"
import { isBusy, type DatasetDetails } from "../datasets/detail/dataset"
import { number } from "../format"
import { Loading, Panel, PrimaryButton, Problem, QuietButton, StatStrip } from "../ui"
import { CleanCopy } from "./CleanCopy"

/** What the server found in the file that was just uploaded. */
export function UploadResult({ id, onAgain }: { id: string; onAgain: () => void }) {
  const router = useRouter()
  const home = useHome()
  const can = useCan()
  const [waiting, setWaiting] = useState(false)
  const { data, error, refetch } = useOwnerData<{ data: DatasetDetails }>(`/tenant-datasets/${id}`, undefined, {
    every: (loaded) => (!loaded || isBusy(loaded.data.status) ? 3_000 : waiting && !loaded.data.excel_url?.startsWith("clean_export::") ? 5_000 : false),
  })
  const dataset = data?.data
  const again = <QuietButton onClick={onAgain}>Upload another file</QuietButton>

  if (!dataset || isBusy(dataset.status)) {
    return (
      <Panel title={dataset ? `Reading ${dataset.name}` : "Reading the file"} description="A large file takes a few minutes. You can leave this page, the server goes on.">
        {error && !dataset ? <Problem error={error} onRetry={refetch} /> : <Loading rows={3} />}
      </Panel>
    )
  }
  if (dataset.status === "error") {
    return (
      <Panel title={`${dataset.name} could not be read`} actions={again}>
        <p role="alert" className="text-sm text-foreground">{dataset.error_message || "The server gave no reason. Check that the file opens on your computer."}</p>
      </Panel>
    )
  }
  const double = dataset.profile?.duplicate_rows
  const empty = dataset.profile?.sparsity_pct
  return (
    <div className="space-y-6">
      <StatStrip
        stats={[
          { label: "Rows", value: number(dataset.row_count) },
          { label: "Columns", value: number(dataset.column_count) },
          { label: "Rows that are there twice", value: number(double), tone: double ? "warn" : undefined },
          { label: "Empty cells", value: empty == null ? "—" : `${number(empty)}%`, tone: empty && empty > 5 ? "warn" : undefined },
        ]}
      />
      <Panel title={`${dataset.name} is ready`} description="You can look at the rows, make charts, ask for a summary and create reports.">
        <div className="flex flex-wrap gap-2">
          <PrimaryButton onClick={() => router.push(`${home}/datasets/${dataset.id}`)}>Open dataset</PrimaryButton>
          {(!!double || !!empty) && can("DATASET_EXPORT") && <CleanCopy dataset={dataset} onWait={() => setWaiting(true)} />}
          {again}
        </div>
      </Panel>
    </div>
  )
}
