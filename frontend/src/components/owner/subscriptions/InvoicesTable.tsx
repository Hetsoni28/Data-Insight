"use client"

import { useState } from "react"
import { INVOICE_STATES, type Invoice } from "@/components/owner/subscriptions/billing"
import { useDebounced, useOwnerList } from "@/components/owner/data"
import { DataTable, TwoLines, type Column } from "@/components/owner/DataTable"
import { date, money } from "@/components/owner/format"
import { Empty, ExportButton, FilterSelect, Panel, SearchField, Status } from "@/components/owner/ui"
import { loadAll, toOptions } from "./export"

const INVOICES: Column<Invoice>[] = [
  { key: "number", header: "Invoice", cell: (i) => <TwoLines first={i.number} second={i.organization ?? "Deleted organization"} /> },
  { key: "status", header: "State", cell: (i) => <Status tone={INVOICE_STATES[i.status].tone}>{INVOICE_STATES[i.status].label}</Status>, hideBelow: "sm" },
  { key: "amount", header: "Amount", align: "right", cell: (i) => money(i.amount, i.currency) },
  { key: "date", header: "Date", align: "right", cell: (i) => date(i.invoice_date), hideBelow: "sm" },
  { key: "due", header: "Due", align: "right", cell: (i) => date(i.due_date), hideBelow: "lg" },
  {
    key: "pdf", header: "PDF", align: "right",
    cell: (i) => i.pdf_url
      ? <a href={i.pdf_url} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">Open<span className="sr-only"> {i.number}</span></a>
      : <span className="text-muted-foreground">None</span>,
  },
]

export function InvoicesTable() {
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState("")
  const filters = { search: useDebounced(search.trim()), status }
  const list = useOwnerList<Invoice>("/owner/billing/invoices", filters, { pageSize: 20, offsetName: "skip" })
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search number or organization" />
        <FilterSelect label="State" all="All states" value={status} onChange={setStatus} options={toOptions(INVOICE_STATES)} />
        <div className="sm:ml-auto">
          <ExportButton filename="invoices" load={async () => (await loadAll<Invoice>("/owner/billing/invoices", filters)).map((i) => ({
            Invoice: i.number, Organization: i.organization ?? "", Amount: i.amount, Currency: i.currency, State: INVOICE_STATES[i.status].label,
            Date: i.invoice_date, Due: i.due_date ?? "",
          }))} />
        </div>
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="Invoices" columns={INVOICES} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch}
          empty={filters.search || status
            ? <Empty title="No invoice matches">Try another search or state.</Empty>
            : <Empty title="No invoices yet">Stripe sends an invoice here each time a customer is charged.</Empty>}
        />
      </Panel>
    </>
  )
}
