"use client"

import { useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { dateTime, milliseconds, money, number, words } from "../format"
import { Empty, Panel } from "../ui"

interface AiRequest {
  id: string; organization: string | null; user: string | null; feature: string; model: string
  tokens: number; cost_usd: number; latency_ms: number; created_at: string
}

const COLUMNS: Column<AiRequest>[] = [
  { key: "feature", header: "Used for", cell: (r) => <TwoLines first={words(r.feature)} second={r.model} /> },
  { key: "who", header: "Who", cell: (r) => <TwoLines first={r.organization ?? "Deleted organization"} second={r.user} />, hideBelow: "sm" },
  { key: "tokens", header: "Tokens", align: "right", cell: (r) => number(r.tokens) },
  { key: "cost", header: "Cost", align: "right", cell: (r) => money(r.cost_usd), hideBelow: "sm" },
  { key: "time", header: "Answered in", align: "right", cell: (r) => milliseconds(r.latency_ms), hideBelow: "md" },
  { key: "at", header: "When", align: "right", cell: (r) => dateTime(r.created_at), hideBelow: "lg" },
]

export function AiRequests() {
  const list = useOwnerList<AiRequest>("/owner/ai/activity", {}, { pageSize: 10 })
  return (
    <Panel title="Latest requests" flush>
      <DataTable
        label="Latest AI requests" columns={COLUMNS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize}
        onPage={list.onPage} error={list.error} onRetry={list.refetch}
        empty={<Empty title="No AI requests yet">They appear here as soon as someone asks Copilot or makes an AI report.</Empty>}
      />
    </Panel>
  )
}
