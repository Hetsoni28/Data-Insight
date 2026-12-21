"use client"

import { useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, words } from "../format"
import { Empty, Panel } from "../ui"

interface StorageEvent {
  id: string; action: string; tenant_name: string | null; user_name: string | null; metadata: Record<string, unknown> | null; created_at: string
}

const COLUMNS: Column<StorageEvent>[] = [
  {
    key: "what", header: "What happened",
    cell: (e) => {
      const name = e.metadata?.file_name ?? e.metadata?.name ?? e.metadata?.bucket
      return <TwoLines first={words(e.action)} second={typeof name === "string" ? <span className="wrap-anywhere">{name}</span> : null} />
    },
  },
  { key: "organization", header: "Organization", cell: (e) => e.tenant_name ?? "Platform", hideBelow: "sm" },
  { key: "who", header: "By", cell: (e) => e.user_name ?? "System", hideBelow: "md" },
  { key: "when", header: "When", align: "right", cell: (e) => ago(e.created_at) },
]

export function StorageHistory() {
  const { data, error, refetch } = useOwnerData<{ activities: StorageEvent[] }>("/owner/storage/activity", { limit: 100 })
  return (
    <Panel flush className="border-t-0">
      <DataTable
        label="Storage history" columns={COLUMNS} rows={data?.activities} pageSize={20} error={error} onRetry={refetch}
        empty={<Empty title="Nothing has happened yet">Uploads, downloads, deletions and backups are listed here.</Empty>}
      />
    </Panel>
  )
}
