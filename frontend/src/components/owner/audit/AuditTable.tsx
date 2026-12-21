"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useDebounced, useOwnerList, type Page } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { dateTime, words } from "../format"
import { useOrganizations } from "../organizations/dialogs"
import { Empty, ExportButton, FilterSelect, Panel, PERIODS, SearchField, Status } from "../ui"
import { AuditDrawer, type AuditEvent } from "./AuditDrawer"

const COLUMNS: Column<AuditEvent>[] = [
  { key: "action", header: "What happened", cell: (e) => <TwoLines first={words(e.action)} second={e.organization ?? "Platform"} /> },
  { key: "who", header: "By", cell: (e) => e.user_name || e.user_email || "System", hideBelow: "sm" },
  { key: "status", header: "Result", cell: (e) => <Status tone={e.status === "failure" ? "bad" : "good"}>{e.status === "failure" ? "Failed" : "Worked"}</Status>, hideBelow: "md" },
  { key: "ip", header: "IP address", cell: (e) => e.ip_address ?? "", hideBelow: "lg" },
  { key: "when", header: "When", align: "right", cell: (e) => dateTime(e.created_at) },
]
const MOST = 5000 // enough for a review, small enough for the browser

export function AuditTable({ areas }: { areas: { area: string; events: number }[] | undefined }) {
  const [search, setSearch] = useState("")
  const [area, setArea] = useState("")
  const [status, setStatus] = useState("")
  const [organization, setOrganization] = useState("")
  const [days, setDays] = useState("")
  const [open, setOpen] = useState<AuditEvent | null>(null)
  const organizations = useOrganizations()
  const filters = { search: useDebounced(search.trim()), area, status, tenant_id: organization, days }
  const list = useOwnerList<AuditEvent>("/owner/audit/events", filters, { pageSize: 25 })

  const loadAll = async () => {
    const used = Object.fromEntries(Object.entries(filters).filter(([, value]) => value))
    const rows: AuditEvent[] = []
    while (rows.length < MOST) {
      const { data } = await api.get<Page<AuditEvent>>("/owner/audit/events", { params: { ...used, limit: 1000, offset: rows.length } })
      rows.push(...data.data)
      if (!data.data.length || rows.length >= (data.total ?? 0)) break
    }
    return rows.map((e) => ({
      Time: e.created_at, Action: e.action, Result: e.status, Organization: e.organization ?? "", Person: e.user_name ?? "", Email: e.user_email ?? "",
      "IP address": e.ip_address ?? "", "Kind of item": e.resource_type ?? "", "Item ID": e.resource_id ?? "", Details: e.details ? JSON.stringify(e.details) : "",
    }))
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search action, person or organization" />
        <FilterSelect label="Area" all="All areas" value={area} onChange={setArea} options={(areas ?? []).map((a) => ({ value: a.area, label: words(a.area) }))} />
        <FilterSelect label="Organization" all="All organizations" value={organization} onChange={setOrganization} options={(organizations.data?.data ?? []).map((o) => ({ value: o.id, label: o.name }))} />
        <FilterSelect label="Result" all="All results" value={status} onChange={setStatus} options={[{ value: "success", label: "Worked" }, { value: "failure", label: "Failed" }]} />
        <FilterSelect label="Period" all="Any time" value={days} onChange={setDays} options={PERIODS} />
        <div className="xl:ml-auto"><ExportButton filename="audit-log" load={loadAll} /></div>
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="Audit log" columns={COLUMNS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} onOpen={setOpen}
          empty={<Empty title="No entry matches">Try another search or fewer filters.</Empty>}
        />
      </Panel>
      {list.total > MOST && <p className="text-sm text-muted-foreground">An export holds the newest 5,000 entries. Choose a shorter period for older ones.</p>}
      {open && <AuditDrawer event={open} onClose={() => setOpen(null)} />}
    </>
  )
}
