"use client"

import { useState } from "react"
import { TimeChart } from "../charts"
import { compact, money, moneyShort, number } from "../format"
import { FilterSelect, Panel } from "../ui"

const MEASURES = [
  { value: "requests", label: "Requests" },
  { value: "tokens", label: "Tokens" },
  { value: "cost_usd", label: "Cost" },
]

export type AiDay = { date: string; requests: number; tokens: number; cost_usd: number }

export function AiUsageChart({ data, error, onRetry }: { data: AiDay[] | undefined; error: unknown; onRetry: () => void }) {
  const [measure, setMeasure] = useState("requests")
  const cost = measure === "cost_usd"
  const { label } = MEASURES.find((m) => m.value === measure)!
  return (
    <Panel title="Per day" actions={<FilterSelect label="Show" value={measure} onChange={setMeasure} options={MEASURES} />}>
      <TimeChart
        label={`AI ${label.toLowerCase()} per day`} x="date" data={data} error={error} onRetry={onRetry} series={[{ key: measure, name: label }]}
        format={cost ? (value) => money(value) : number} axis={cost ? moneyShort : compact} empty="No AI requests in this period."
      />
    </Panel>
  )
}
