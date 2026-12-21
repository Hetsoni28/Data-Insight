"use client"

import { useState } from "react"
import { ApiKeys } from "@/components/owner/api/ApiKeys"
import { ApiRequests } from "@/components/owner/api/ApiRequests"
import { ApiUse, type ApiOverview } from "@/components/owner/api/ApiUse"
import { useOwnerData, useTab } from "@/components/owner/data"
import { change, milliseconds, number } from "@/components/owner/format"
import { FilterSelect, OwnerPage, PERIODS, RefreshButton, StatStrip, TabBar } from "@/components/owner/ui"

const TABS = [
  { value: "use", label: "Use" },
  { value: "requests", label: "Requests" },
  { value: "keys", label: "Keys" },
] as const

export default function ApiPage() {
  const [tab, setTab] = useTab(TABS.map((t) => t.value))
  const [days, setDays] = useState("30")
  const { data: o, error, refetch } = useOwnerData<ApiOverview>("/owner/api-gateway/overview", { days })
  return (
    <OwnerPage
      title="API"
      description="Requests that customers' own programs make with an API key. Organizations create their keys themselves."
      actions={<><FilterSelect label="Period" value={days} onChange={setDays} options={PERIODS} /><RefreshButton /></>}
    >
      <StatStrip
        loading={!o} error={!o && error} onRetry={refetch}
        stats={[
          { label: "Requests", value: number(o?.requests), note: change(o?.change, `the ${days} days before`) },
          { label: "Failed", value: o && `${number(o.failed_share)}%`, note: o && `${number(o.failed)} requests`, tone: o && o.failed_share >= 5 ? "warn" : undefined },
          { label: "Average answer time", value: milliseconds(o?.avg_latency_ms) },
          { label: "Active keys", value: number(o?.active_keys) },
        ]}
      />
      <TabBar label="API" value={tab} onChange={setTab} tabs={[...TABS]} />
      {tab === "use" ? <ApiUse overview={o} error={error} onRetry={refetch} /> : tab === "requests" ? <ApiRequests /> : <ApiKeys />}
    </OwnerPage>
  )
}
