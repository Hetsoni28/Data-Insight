"use client"

import { useParams } from "next/navigation"
import { useCan, useHome, type Permission } from "../../access"
import { useTab } from "../../data"
import { bytes, date, number } from "../../format"
import { Notice, OwnerPage, PageLink, Panel, Problem, StatStrip, TabBar } from "../../ui"
import { Charts } from "./Charts"
import { Clean } from "./Clean"
import { ColumnsTable } from "./ColumnsTable"
import { Compare } from "./Compare"
import { DataRows } from "./DataRows"
import { useDataset } from "./dataset"
import { DatasetActions } from "./DatasetActions"
import { Forecast } from "./Forecast"
import { Summary } from "./Summary"

const TABS: { value: string; label: string; Content: typeof DataRows; needs?: Permission }[] = [
  { value: "data", label: "Data", Content: DataRows },
  { value: "columns", label: "Columns", Content: ColumnsTable },
  { value: "summary", label: "AI summary", Content: Summary },
  { value: "charts", label: "Charts", Content: Charts, needs: "DATASET_QUERY" },
  { value: "compare", label: "Compare", Content: Compare },
  { value: "clean", label: "Clean", Content: Clean, needs: "DATASET_EXPORT" },
  { value: "forecast", label: "Forecast", Content: Forecast, needs: "DATASET_ANALYZE" },
]

/** One dataset, for every role. Each person sees only the tabs and buttons their role allows. */
export function DatasetPage() {
  const { id } = useParams<{ id: string }>()
  const can = useCan()
  const tabs = TABS.filter((tab) => !tab.needs || can(tab.needs))
  const { data, error, refetch } = useDataset(id)
  const [tab, setTab] = useTab(tabs.map((one) => one.value))
  const dataset = data?.data
  const { Content } = tabs.find((one) => one.value === tab) ?? tabs[0]
  const home = useHome()

  if (error && !dataset) {
    return (
      <OwnerPage title="Dataset" actions={<PageLink href={`${home}/datasets`}>All datasets</PageLink>}>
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
      <TabBar label="Parts of the dataset" tabs={tabs} value={tab} onChange={setTab} />
      {dataset && <Content key={dataset.id} dataset={dataset} />}
    </OwnerPage>
  )
}
