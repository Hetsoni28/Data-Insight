"use client"

import { useState } from "react"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { DataTable, type Column } from "../../DataTable"
import { useOwnerData, type Page } from "../../data"
import { bytes, number } from "../../format"
import { Empty, FilterSelect, Panel } from "../../ui"
import { columnsOf, useDataset, type DatasetDetails } from "./dataset"

interface Fact { id: string; name: string; here: React.ReactNode; there: React.ReactNode }

function ColumnNames({ title, names }: { title: string; names: string[] }) {
  return (
    <Panel title={title} description={names.length === 1 ? "1 column" : `${names.length} columns`}>
      <p className="wrap-anywhere text-sm text-foreground">{names.join(", ") || "None"}</p>
    </Panel>
  )
}

function Comparison({ dataset, otherId }: { dataset: DatasetDetails; otherId: string }) {
  const { data, error, refetch } = useDataset(otherId)
  const other = data?.data.id === otherId ? data.data : undefined
  const percent = (value: number | null) => (value == null ? "—" : `${number(value)}%`)
  const facts: Fact[] | undefined = other && [
    { id: "rows", name: "Rows", here: number(dataset.row_count), there: number(other.row_count) },
    { id: "columns", name: "Columns", here: number(dataset.column_count), there: number(other.column_count) },
    { id: "quality", name: "Data quality", here: percent(dataset.data_quality_score), there: percent(other.data_quality_score) },
    { id: "size", name: "Size", here: bytes(dataset.file_size_bytes), there: bytes(other.file_size_bytes) },
  ]
  const table: Column<Fact>[] = [
    { key: "name", header: "", cell: (f) => f.name },
    { key: "here", header: dataset.name, align: "right", cell: (f) => f.here },
    { key: "there", header: other?.name ?? "Other dataset", align: "right", cell: (f) => f.there },
  ]
  const here = columnsOf(dataset).map((c) => c.name)
  const there = other ? columnsOf(other).map((c) => c.name) : []
  return (
    <>
      <Panel flush className="border-t-0">
        <DataTable label="Comparison" columns={table} rows={facts} error={error} onRetry={refetch} empty={null} />
      </Panel>
      {other && (
        <div className="grid gap-6 lg:grid-cols-3">
          <ColumnNames title="In both" names={here.filter((name) => there.includes(name))} />
          <ColumnNames title={`Only in ${dataset.name}`} names={here.filter((name) => !there.includes(name))} />
          <ColumnNames title={`Only in ${other.name}`} names={there.filter((name) => !here.includes(name))} />
        </div>
      )}
    </>
  )
}

export function Compare({ dataset }: { dataset: DatasetDetails }) {
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const { data } = useOwnerData<Page<{ id: string; name: string }>>("/tenant-datasets/", { limit: 100, workspace_id: workspace?.id })
  const [chosen, setChosen] = useState("")
  const others = data?.data.filter((one) => one.id !== dataset.id) ?? []
  if (data && !others.length) return <Panel><Empty title="There is no other dataset in this workspace">Upload a second one to compare them.</Empty></Panel>
  return (
    <div className="space-y-6">
      <FilterSelect label="Compare with" value={chosen} onChange={setChosen} all="Choose a dataset to compare with" options={others.map((one) => ({ value: one.id, label: one.name }))} />
      {chosen
        ? <Comparison dataset={dataset} otherId={chosen} />
        : <Panel><Empty title="Choose another dataset">You then see the size, the quality and the columns next to each other.</Empty></Panel>}
    </div>
  )
}
