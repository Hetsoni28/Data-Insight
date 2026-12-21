"use client"

import { BarList, TimeChart } from "../charts"
import { DataTable, type Column } from "../DataTable"
import { milliseconds, number } from "../format"
import { Empty, Panel } from "../ui"
import { codeLabel } from "./codes"

interface Endpoint { method: string; endpoint: string; requests: number; failed: number; avg_latency_ms: number | null }
export interface ApiOverview {
  requests: number; change: number | null; failed: number; failed_share: number; avg_latency_ms: number | null; active_keys: number
  daily: { date: string; requests: number; failed: number }[]
  status_codes: { code: number; requests: number }[]
  endpoints: Endpoint[]
}

const NOTHING = "No API requests in this period"

const COLUMNS: Column<Endpoint & { id: string }>[] = [
  { key: "endpoint", header: "Address", cell: (e) => <span className="wrap-anywhere font-medium">{e.method} {e.endpoint}</span>, sort: (e) => e.endpoint },
  { key: "requests", header: "Requests", align: "right", cell: (e) => number(e.requests), sort: (e) => e.requests },
  { key: "failed", header: "Failed", align: "right", cell: (e) => number(e.failed), sort: (e) => e.failed, hideBelow: "sm" },
  { key: "time", header: "Answers in", align: "right", cell: (e) => milliseconds(e.avg_latency_ms), sort: (e) => e.avg_latency_ms, hideBelow: "sm" },
]

export function ApiUse({ overview: o, error, onRetry }: { overview: ApiOverview | undefined; error: unknown; onRetry: () => void }) {
  return (
    <>
      <Panel title="Requests per day">
        <TimeChart
          label="API requests per day" x="date" kind="line" data={o?.daily} error={error} onRetry={onRetry}
          series={[{ key: "requests", name: "All" }, { key: "failed", name: "Failed" }]} empty={NOTHING}
        />
      </Panel>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="Most used addresses" flush>
          <DataTable
            label="Most used addresses" columns={COLUMNS} rows={o?.endpoints.map((e) => ({ ...e, id: `${e.method} ${e.endpoint}` }))} pageSize={10}
            error={error} onRetry={onRetry} defaultSort={{ key: "requests", descending: true }} empty={<Empty title={NOTHING} />}
          />
        </Panel>
        <Panel title="Failed requests" description="What the server answered.">
          <BarList empty="No request failed" items={o?.status_codes.map((c) => ({ key: String(c.code), label: codeLabel(c.code), value: c.requests }))} />
        </Panel>
      </div>
    </>
  )
}
