"use client"

import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, compact, milliseconds, money, number } from "../format"
import { Empty, Panel, Status } from "../ui"

interface Model {
  name: string; role: "default" | "backup" | "earlier"; input_price: number | null; output_price: number | null
  requests: number; tokens: number; cost_usd: number; avg_latency_ms: number | null
}
export interface Provider {
  id: string; name: string; configured: boolean; requests: number; cost_usd: number; last_used_at: string | null; models: Model[]
}

const ROLES = { default: "Used first", backup: "Used when the first one fails", earlier: "No longer in the settings" }

const COLUMNS: Column<Model & { id: string }>[] = [
  { key: "name", header: "Model", cell: (m) => <TwoLines first={m.name} second={ROLES[m.role]} /> },
  { key: "requests", header: "Requests", align: "right", cell: (m) => number(m.requests) },
  { key: "tokens", header: "Tokens", align: "right", cell: (m) => compact(m.tokens), hideBelow: "md" },
  { key: "cost", header: "Cost", align: "right", cell: (m) => money(m.cost_usd) },
  { key: "time", header: "Answers in", align: "right", cell: (m) => milliseconds(m.avg_latency_ms), hideBelow: "sm" },
  {
    key: "price", header: "Price per million tokens", align: "right", hideBelow: "lg",
    cell: (m) => (m.input_price == null ? "Not known" : `$${m.input_price} in, $${m.output_price} out`),
  },
]

/** One AI service and the models of it that this server uses. */
export function ProviderPanel({ provider }: { provider: Provider }) {
  return (
    <Panel
      title={provider.name} flush
      description={provider.last_used_at ? `Last used ${ago(provider.last_used_at).toLowerCase()}` : "Not used in the last 30 days"}
      actions={<span className="text-sm"><Status tone={provider.configured ? "good" : "neutral"}>{provider.configured ? "Set up" : "No API key"}</Status></span>}
    >
      <DataTable
        label={`Models of ${provider.name}`} columns={COLUMNS} empty={<Empty title="No models" />}
        rows={provider.models.map((model) => ({ ...model, id: model.name }))}
      />
    </Panel>
  )
}
