"use client"

import { useState } from "react"
import { AiOrganizations, type OrganizationUsage } from "@/components/owner/ai/AiOrganizations"
import { AiRequests } from "@/components/owner/ai/AiRequests"
import { AiUsageChart, type AiDay } from "@/components/owner/ai/AiUsageChart"
import { BarList } from "@/components/owner/charts"
import { useOwnerData } from "@/components/owner/data"
import { change, compact, milliseconds, money, number, plural, words } from "@/components/owner/format"
import { FilterSelect, OwnerPage, Panel, PERIODS, RefreshButton, StatStrip } from "@/components/owner/ui"

interface Usage {
  totals: { requests: number; tokens: number; cost_usd: number; avg_latency_ms: number | null; people: number; organizations: number }
  change: Record<"requests" | "tokens" | "cost_usd" | "avg_latency_ms", number | null>
  daily: AiDay[]
  models: { model: string; provider: string; requests: number; cost_usd: number }[]
  features: { feature: string; requests: number; cost_usd: number }[]
  organizations: OrganizationUsage[]
}

const NOTHING = "No AI requests in this period."

export default function AiUsagePage() {
  const [days, setDays] = useState("30")
  const { data, error, refetch } = useOwnerData<Usage>("/owner/ai/usage", { days })
  const t = data?.totals
  const before = `the ${days} days before`

  return (
    <OwnerPage
      title="AI usage"
      description="Every AI answer your customers received, with its tokens and cost. Requests that failed are not recorded."
      actions={<><FilterSelect label="Period" value={days} onChange={setDays} options={PERIODS} /><RefreshButton /></>}
    >
      <StatStrip
        loading={!data} error={!data && error} onRetry={refetch}
        stats={[
          { label: "Requests", value: number(t?.requests), note: change(data?.change.requests, before) },
          { label: "Tokens", value: compact(t?.tokens), note: change(data?.change.tokens, before) },
          { label: "Cost", value: money(t?.cost_usd), note: change(data?.change.cost_usd, before) },
          { label: "Average answer time", value: milliseconds(t?.avg_latency_ms), note: t && `${plural(t.people, "person", "people")} in ${plural(t.organizations, "organization")}` },
        ]}
      />
      <AiUsageChart data={data?.daily} error={error} onRetry={refetch} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="What AI is used for">
          <BarList empty={NOTHING} items={data?.features.map((f) => ({ key: f.feature, label: words(f.feature), value: f.requests, note: money(f.cost_usd) }))} />
        </Panel>
        <Panel title="Models">
          <BarList empty={NOTHING} items={data?.models.map((m) => ({ key: `${m.provider}${m.model}`, label: `${m.model} (${m.provider})`, value: m.requests, note: money(m.cost_usd) }))} />
        </Panel>
      </div>
      <AiOrganizations rows={data?.organizations} error={error} onRetry={refetch} />
      <AiRequests />
    </OwnerPage>
  )
}
