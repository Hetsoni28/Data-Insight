"use client"

import { useOwnerData, useTab } from "@/components/owner/data"
import { bytes, money, plural } from "@/components/owner/format"
import { Backups } from "@/components/owner/storage/Backups"
import { Files } from "@/components/owner/storage/Files"
import { StorageHistory } from "@/components/owner/storage/StorageHistory"
import { StorageUse } from "@/components/owner/storage/StorageUse"
import { OwnerPage, RefreshButton, StatStrip, TabBar } from "@/components/owner/ui"

interface Overview {
  total_bytes: number; monthly_cost_usd: number; cost_per_gb: number
  datasets: { count: number; bytes: number }
  files: { count: number; bytes: number }
  backups: { count: number; bytes: number }
}

const TABS = [
  { value: "use", label: "Use" },
  { value: "backups", label: "Backups" },
  { value: "files", label: "Files" },
  { value: "activity", label: "History" },
] as const

export default function StoragePage() {
  const [tab, setTab] = useTab(TABS.map((t) => t.value))
  const { data: o, error, refetch } = useOwnerData<Overview>("/owner/storage/overview")
  return (
    <OwnerPage title="Storage" description="Datasets, files and backups of every organization." actions={<RefreshButton />}>
      <StatStrip
        loading={!o} error={!o && error} onRetry={refetch}
        stats={[
          { label: "Everything together", value: bytes(o?.total_bytes), note: o && `About ${money(o.monthly_cost_usd)} a month at $${o.cost_per_gb} per GB` },
          { label: "Datasets", value: bytes(o?.datasets.bytes), note: o && plural(o.datasets.count, "dataset") },
          { label: "Files", value: bytes(o?.files.bytes), note: o && plural(o.files.count, "file") },
          { label: "Backups", value: bytes(o?.backups.bytes), note: o && plural(o.backups.count, "backup") },
        ]}
      />
      <TabBar label="Storage" value={tab} onChange={setTab} tabs={[...TABS]} />
      {tab === "use" ? <StorageUse /> : tab === "backups" ? <Backups /> : tab === "files" ? <Files /> : <StorageHistory />}
    </OwnerPage>
  )
}
