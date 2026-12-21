"use client"

import { AuditTable } from "@/components/owner/audit/AuditTable"
import { useOwnerData } from "@/components/owner/data"
import { number } from "@/components/owner/format"
import { OwnerPage, RefreshButton, StatStrip } from "@/components/owner/ui"

interface Overview {
  total: number; last_24h: number; last_30d: number; failed_30d: number; people_30d: number
  areas: { area: string; events: number }[]
}

export default function AuditLogPage() {
  const { data: o, error, refetch } = useOwnerData<Overview>("/owner/audit/overview")
  return (
    <OwnerPage title="Audit log" description="What people and the system did, in every organization. Entries cannot be changed here." actions={<RefreshButton />}>
      <StatStrip
        loading={!o} error={!o && error} onRetry={refetch}
        stats={[
          { label: "Last 24 hours", value: number(o?.last_24h) },
          { label: "Last 30 days", value: number(o?.last_30d), note: o && `${number(o.total)} in total` },
          { label: "Failed, 30 days", value: number(o?.failed_30d) },
          { label: "People, 30 days", value: number(o?.people_30d) },
        ]}
      />
      <AuditTable areas={o?.areas} />
    </OwnerPage>
  )
}
