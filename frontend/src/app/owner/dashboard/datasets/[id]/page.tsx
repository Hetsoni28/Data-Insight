"use client"

import { useParams } from "next/navigation"
import { useTab } from "@/components/owner/data"
import { bytes, date, number } from "@/components/owner/format"
import { Charts } from "@/components/owner/datasets/detail/Charts"
import { Clean } from "@/components/owner/datasets/detail/Clean"
import { ColumnsTable } from "@/components/owner/datasets/detail/ColumnsTable"
import { Compare } from "@/components/owner/datasets/detail/Compare"
import { DataRows } from "@/components/owner/datasets/detail/DataRows"
import { useDataset } from "@/components/owner/datasets/detail/dataset"
import { DatasetActions } from "@/components/owner/datasets/detail/DatasetActions"
import { Forecast } from "@/components/owner/datasets/detail/Forecast"
import { Summary } from "@/components/owner/datasets/detail/Summary"
import { Notice, OwnerPage, PageLink, Panel, Problem, StatStrip, TabBar } from "@/components/owner/ui"

const TABS = [
  { value: "data", label: "Data", Content: DataRows },
  { value: "columns", label: "Columns", Content: ColumnsTable },
  { value: "summary", label: "AI summary", Content: Summary },
  { value: "charts", label: "Charts", Content: Charts },
  { value: "compare", label: "Compare", Content: Compare },
  { value: "clean", label: "Clean", Content: Clean },
  { value: "forecast", label: "Forecast", Content: Forecast },
]
const NAMES = TABS.map((tab) => tab.value)

export default function DatasetDetailsPage() {
  const { id } = useParams<{ id: string }>()
  const { data, error, refetch } = useDataset(id)
  const [tab, setTab] = useTab(NAMES)
  const dataset = data?.data
  const { Content } = TABS.find((one) => one.value === tab) ?? TABS[0]

  if (error && !dataset) {
    return (
      <OwnerPage title="Dataset" actions={<PageLink href="/owner/dashboard/datasets">All datasets</PageLink>}>
        <Panel><Problem error={error} onRetry={refetch} /></Panel>
      </OwnerPage>
    )
  }
  return (
    <OwnerPage
      title={dataset?.name ?? "Dataset"} description={dataset && (dataset.description || `${dataset.original_filename}, uploaded by ${dataset.owner.name}`)}
      actions={dataset && <DatasetActions dataset={dataset} />}
    >
      {dataset?.status === "error" && <Notice>The server could not finish its work on this file. {dataset.error_message}</Notice>}
      <StatStrip
        loading={!dataset}
        stats={[
          { label: "Rows", value: number(dataset?.row_count) },
          { label: "Columns", value: number(dataset?.column_count) },
          { label: "Data quality", value: dataset?.data_quality_score == null ? "—" : `${number(dataset.data_quality_score)}%`, note: "Less for empty cells and double rows" },
          { label: "Size", value: bytes(dataset?.file_size_bytes), note: dataset && `${dataset.file_type.toUpperCase()}, changed ${date(dataset.updated_at)}` },
        ]}
      />
      <TabBar label="Parts of the dataset" tabs={TABS} value={tab} onChange={setTab} />
      {dataset && <Content key={dataset.id} dataset={dataset} />}
    </OwnerPage>
  )
}
