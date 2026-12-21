"use client"

import { DataTable, type Column } from "../../DataTable"
import { useOwnerData } from "../../data"
import { Empty, Panel } from "../../ui"
import type { DatasetDetails } from "./dataset"

type Row = { id: string; values: Record<string, unknown> }

const NUMBER = /^(U?Int|Float|Decimal)/

export function DataRows({ dataset }: { dataset: DatasetDetails }) {
  const { data, error, refetch } = useOwnerData<{ data: { columns: { name: string; type: string }[]; rows: Record<string, unknown>[] } }>(`/tenant-datasets/${dataset.id}/preview`)
  const columns: Column<Row>[] = (data?.data.columns ?? [{ name: "Loading", type: "" }]).map(({ name, type }) => ({
    key: name, header: name, align: NUMBER.test(type) ? "right" : undefined, className: "max-w-80 truncate whitespace-nowrap",
    cell: (row) => (row.values[name] == null || row.values[name] === "" ? <span className="text-muted-foreground">Empty</span> : String(row.values[name])),
  }))
  const rows = data?.data.rows.map((values, index) => ({ id: String(index), values }))
  const partly = rows && dataset.row_count != null && dataset.row_count > rows.length
  return (
    <Panel title="Data" description={partly ? `The first ${rows.length} rows of the file.` : "All rows of the file."} flush>
      <DataTable label="Rows of the dataset" columns={columns} rows={rows} pageSize={10} error={error} onRetry={refetch} empty={<Empty title="This file has no rows" />} />
    </Panel>
  )
}
