"use client"

import { useState } from "react"
import { useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { dateTime, milliseconds, number } from "../format"
import { Empty, FilterSelect, Panel, Status } from "../ui"

interface Delivery {
  id: string; webhook: string | null; organization: string | null; success: boolean; status_code: number | null
  latency_ms: number | null; retries: number; error: string | null; created_at: string
}

const COLUMNS: Column<Delivery>[] = [
  { key: "webhook", header: "Webhook", cell: (d) => <TwoLines first={d.webhook ?? "Deleted webhook"} second={d.organization} /> },
  { key: "result", header: "Result", cell: (d) => <Status tone={d.success ? "good" : "bad"}>{d.success ? "Arrived" : d.status_code ? `Refused (${d.status_code})` : "No answer"}</Status> },
  { key: "error", header: "Problem", cell: (d) => <span className="wrap-anywhere text-muted-foreground">{d.error}</span>, hideBelow: "lg", className: "max-w-sm" },
  { key: "retries", header: "Tried again", align: "right", cell: (d) => number(d.retries), hideBelow: "md" },
  { key: "time", header: "Took", align: "right", cell: (d) => milliseconds(d.latency_ms), hideBelow: "lg" },
  { key: "when", header: "When", align: "right", cell: (d) => dateTime(d.created_at), hideBelow: "sm" },
]

export function Deliveries() {
  const [failed, setFailed] = useState("")
  const list = useOwnerList<Delivery>("/owner/integrations/deliveries", { failed_only: failed }, { pageSize: 15 })
  return (
    <Panel
      title="Sent messages" flush
      actions={<FilterSelect label="Result" all="All messages" value={failed} onChange={setFailed} options={[{ value: "true", label: "Failed only" }]} />}
    >
      <DataTable
        label="Sent messages" columns={COLUMNS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
        error={list.error} onRetry={list.refetch} empty={<Empty title={failed ? "No message failed" : "Nothing has been sent yet"} />}
      />
    </Panel>
  )
}
