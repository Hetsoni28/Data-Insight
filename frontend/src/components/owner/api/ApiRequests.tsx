"use client"

import { useState } from "react"
import { useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { dateTime, milliseconds } from "../format"
import { Empty, FilterSelect, Panel, Status } from "../ui"
import { codeLabel, codeTone } from "./codes"

interface ApiRequest {
  id: string; method: string; endpoint: string; status_code: number; latency_ms: number
  key_name: string | null; organization: string | null; created_at: string
}

const COLUMNS: Column<ApiRequest>[] = [
  { key: "endpoint", header: "Request", cell: (r) => <TwoLines first={<span className="wrap-anywhere">{r.method} {r.endpoint}</span>} second={r.organization ?? "Deleted organization"} /> },
  { key: "status", header: "Answer", cell: (r) => <Status tone={codeTone(r.status_code)}>{codeLabel(r.status_code)}</Status> },
  { key: "key", header: "Key", cell: (r) => r.key_name ?? "Deleted key", hideBelow: "md" },
  { key: "time", header: "Took", align: "right", cell: (r) => milliseconds(r.latency_ms), hideBelow: "sm" },
  { key: "at", header: "When", align: "right", cell: (r) => dateTime(r.created_at), hideBelow: "lg" },
]

export function ApiRequests() {
  const [failed, setFailed] = useState("")
  const list = useOwnerList<ApiRequest>("/owner/api-gateway/requests", { failed_only: failed }, { pageSize: 20 })
  return (
    <>
      <div><FilterSelect label="Requests" all="All requests" value={failed} onChange={setFailed} options={[{ value: "true", label: "Failed only" }]} /></div>
      <Panel flush className="border-t-0">
        <DataTable
          label="API requests" columns={COLUMNS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch}
          empty={failed ? <Empty title="No failed requests" /> : <Empty title="No API requests yet">They appear here when a program uses an API key.</Empty>}
        />
      </Panel>
    </>
  )
}
