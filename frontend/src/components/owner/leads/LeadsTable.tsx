"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useDebounced, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { date, number } from "../format"
import { Empty, ExportButton, FilterSelect, Panel, SearchField, Status } from "../ui"
import { LeadDrawer } from "./LeadDrawer"
import { OPTIONS, STEPS, type Lead } from "./steps"

const COLUMNS: Column<Lead>[] = [
  { key: "company", header: "Company", cell: (l) => <TwoLines first={l.company_name} second={l.industry} /> },
  { key: "contact", header: "Contact", cell: (l) => <TwoLines first={l.contact_person} second={l.business_email} />, hideBelow: "sm" },
  { key: "status", header: "Step", cell: (l) => <Status tone={STEPS[l.status].tone}>{STEPS[l.status].label}</Status> },
  { key: "users", header: "Expected users", align: "right", cell: (l) => number(l.expected_users), hideBelow: "lg" },
  { key: "assigned", header: "Handled by", cell: (l) => l.assigned_to || "Nobody", hideBelow: "md" },
  { key: "date", header: "Received", align: "right", cell: (l) => date(l.created_at), hideBelow: "sm" },
]

const PAGE = 20

export function LeadsTable() {
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState("")
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<Lead | null>(null)
  const wanted = useDebounced(search.trim())
  const leads = useOwnerData<{ items: Lead[]; total: number }>("/leads/", { status, search: wanted, page, limit: PAGE })

  const loadAll = async () => {
    const rows: Lead[] = []
    for (let next = 1; ; next++) {
      const { data } = await api.get<{ items: Lead[]; pages: number }>("/leads/", {
        params: { page: next, limit: 100, ...(status && { status }), ...(wanted && { search: wanted }) },
      })
      rows.push(...data.items)
      if (next >= data.pages) break
    }
    return rows.map((l) => ({
      Number: l.lead_id, Company: l.company_name, Contact: l.contact_person, Email: l.business_email, Phone: l.phone ?? "",
      Industry: l.industry ?? "", Step: STEPS[l.status].label, "Handled by": l.assigned_to ?? "", Received: l.created_at,
    }))
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={(value) => { setSearch(value); setPage(1) }} placeholder="Search company, person or email" />
        <FilterSelect label="Step" all="All steps" value={status} onChange={(value) => { setStatus(value); setPage(1) }} options={OPTIONS} />
        <div className="sm:ml-auto"><ExportButton filename="leads" load={loadAll} /></div>
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="Leads" columns={COLUMNS} rows={leads.data?.items} total={leads.data?.total ?? 0} page={page} pageSize={PAGE} onPage={setPage}
          error={leads.error} onRetry={leads.refetch} onOpen={setOpen}
          empty={wanted || status
            ? <Empty title="No lead matches">Try another search or step.</Empty>
            : <Empty title="No leads yet">When a company fills in the contact form on your website, it appears here and you get a notification.</Empty>}
        />
      </Panel>
      {open && <LeadDrawer key={open.id} lead={open} onClose={() => setOpen(null)} />}
    </>
  )
}
