"use client"

import { useState } from "react"
import { useOwnerList } from "@/components/owner/data"
import { DataTable, TwoLines, type Column } from "@/components/owner/DataTable"
import { ago, words } from "@/components/owner/format"
import { Empty, Panel, Status } from "@/components/owner/ui"
import { CapacityRequest, requestState } from "./requests"
import { RequestDrawer } from "./RequestDrawer"

const REQUESTS: Column<CapacityRequest>[] = [
  { key: "what", header: "Request", cell: (r) => <TwoLines first={`${words(r.resource_type)}: ${r.requested_capacity}`} second={r.organization} /> },
  { key: "status", header: "State", cell: (r) => <Status tone={requestState(r.status).tone}>{requestState(r.status).label}</Status> },
  { key: "who", header: "Asked by", cell: (r) => r.user ?? "Deleted account", hideBelow: "md" },
  { key: "when", header: "When", align: "right", cell: (r) => ago(r.created_at), hideBelow: "sm" },
]

export function RequestsTable() {
  const list = useOwnerList<CapacityRequest>("/owner/billing/requests", {}, { pageSize: 20, offsetName: "skip" })
  const [open, setOpen] = useState<CapacityRequest | null>(null)
  return (
    <>
      <Panel flush className="border-t-0">
        <DataTable
          label="Requests from customers" columns={REQUESTS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} onOpen={setOpen}
          empty={<Empty title="No requests yet">When an organization asks for more storage, more AI or its own database, it appears here and you get a notification.</Empty>}
        />
      </Panel>
      {open && <RequestDrawer key={open.id} request={open} onClose={() => setOpen(null)} />}
    </>
  )
}
