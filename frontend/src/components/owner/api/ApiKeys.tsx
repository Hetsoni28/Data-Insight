"use client"

import { useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, date, number } from "../format"
import { Empty, Panel, Status, type Tone } from "../ui"

interface ApiKey {
  id: string; name: string; prefix: string; organization: string | null; created_by: string | null
  status: "active" | "revoked" | "expired"; usage_count: number; created_at: string; last_used_at: string | null
}

const STATES: Record<ApiKey["status"], { tone: Tone; label: string }> = {
  active: { tone: "good", label: "Active" },
  revoked: { tone: "neutral", label: "Withdrawn" },
  expired: { tone: "neutral", label: "Expired" },
}

const COLUMNS: Column<ApiKey>[] = [
  { key: "name", header: "Key", cell: (k) => <TwoLines first={k.name} second={<span className="font-mono text-xs">{k.prefix}…</span>} />, sort: (k) => k.name },
  { key: "organization", header: "Organization", cell: (k) => <TwoLines first={k.organization ?? "Deleted organization"} second={k.created_by && `Made by ${k.created_by}`} />, sort: (k) => k.organization, hideBelow: "sm" },
  { key: "status", header: "State", cell: (k) => <Status tone={STATES[k.status].tone}>{STATES[k.status].label}</Status>, sort: (k) => k.status },
  { key: "uses", header: "Requests", align: "right", cell: (k) => number(k.usage_count), sort: (k) => k.usage_count, hideBelow: "md" },
  { key: "last", header: "Last used", align: "right", cell: (k) => (k.last_used_at ? ago(k.last_used_at) : "Never"), sort: (k) => k.last_used_at, hideBelow: "md" },
  { key: "created", header: "Created", align: "right", cell: (k) => date(k.created_at), sort: (k) => k.created_at, hideBelow: "lg" },
]

export function ApiKeys() {
  const { data, error, refetch } = useOwnerData<{ data: ApiKey[] }>("/owner/api-gateway/keys")
  return (
    <Panel flush className="border-t-0">
      <DataTable
        label="API keys" columns={COLUMNS} rows={data?.data} pageSize={20} error={error} onRetry={refetch} defaultSort={{ key: "last", descending: true }}
        empty={<Empty title="No API keys yet">Admins of an organization can create keys in their settings.</Empty>}
      />
    </Panel>
  )
}
