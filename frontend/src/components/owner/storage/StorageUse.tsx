"use client"

import { useState } from "react"
import { TimeChart } from "../charts"
import { useOwnerData } from "../data"
import { DataTable, type Column } from "../DataTable"
import { bytes, isUnlimited, number } from "../format"
import { Empty, FilterSelect, Meter, Panel, PERIODS } from "../ui"

interface OrganizationUse { id: string; name: string; used_bytes: number; max_storage_gb: number; file_count: number; percent_used: number }

const COLUMNS: Column<OrganizationUse>[] = [
  { key: "name", header: "Organization", cell: (o) => <span className="font-medium">{o.name}</span>, sort: (o) => o.name },
  { key: "files", header: "Files", align: "right", cell: (o) => number(o.file_count), sort: (o) => o.file_count, hideBelow: "sm" },
  { key: "used", header: "Used", align: "right", cell: (o) => bytes(o.used_bytes), sort: (o) => o.used_bytes },
  {
    key: "limit", header: "Of the limit", className: "min-w-28 sm:min-w-40",
    cell: (o) => isUnlimited(o.max_storage_gb, "storage")
      ? <span className="text-muted-foreground">No limit</span>
      : (
        <span className="block space-y-1.5">
          <span className="block tabular-nums">{number(o.percent_used)}% of {number(o.max_storage_gb)} GB</span>
          <Meter percent={o.percent_used} label={`Storage of ${o.name}`} />
        </span>
      ),
  },
]

export function StorageUse() {
  const [days, setDays] = useState("30")
  const growth = useOwnerData<{ data: { date: string; total_bytes: number }[] }>("/owner/storage/analytics", { days })
  const organizations = useOwnerData<{ organizations: OrganizationUse[] }>("/owner/storage/organizations", { limit: 500 })
  return (
    <>
      <Panel
        title="Stored data" description="Datasets and files at the end of each day"
        actions={<FilterSelect label="Period" value={days} onChange={setDays} options={PERIODS} />}
      >
        <TimeChart
          label="Stored data per day" x="date" data={growth.data?.data} error={growth.error} onRetry={growth.refetch}
          series={[{ key: "total_bytes", name: "Stored" }]} format={bytes} axis={bytes} empty="Nothing is stored yet."
        />
      </Panel>
      <Panel title="Organizations" flush>
        <DataTable
          label="Storage per organization" columns={COLUMNS} rows={organizations.data?.organizations} pageSize={15}
          error={organizations.error} onRetry={organizations.refetch} defaultSort={{ key: "used", descending: true }}
          empty={<Empty title="No organizations yet">Each organization you create under Organizations shows its storage here.</Empty>}
        />
      </Panel>
    </>
  )
}
