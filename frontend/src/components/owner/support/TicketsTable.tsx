"use client"

import { useState } from "react"
import { useDebounced, useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago } from "../format"
import { Empty, FilterSelect, Panel, PrimaryButton, SearchField, Status } from "../ui"
import { NewTicketDialog } from "./NewTicketDialog"
import { TicketDrawer } from "./TicketDrawer"
import { PRIORITIES, PRIORITY_OPTIONS, STATE_OPTIONS, TICKET_STATES, type Ticket } from "./tickets"

const COLUMNS: Column<Ticket>[] = [
  { key: "subject", header: "Ticket", cell: (t) => <TwoLines first={t.subject} second={t.organization ?? "Platform"} /> },
  { key: "status", header: "State", cell: (t) => <Status tone={TICKET_STATES[t.status].tone}>{TICKET_STATES[t.status].label}</Status>, hideBelow: "sm" },
  { key: "priority", header: "Priority", cell: (t) => <span className={t.priority === "critical" ? "font-medium text-red-700 dark:text-red-400" : undefined}>{PRIORITIES[t.priority]}</span> },
  { key: "assignee", header: "Handled by", cell: (t) => t.assignee ?? "Nobody", hideBelow: "md" },
  { key: "created", header: "Opened", align: "right", cell: (t) => ago(t.created_at), hideBelow: "sm" },
]

export function TicketsTable() {
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState("unsolved")
  const [priority, setPriority] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const filters = { search: useDebounced(search.trim()), priority, ...(status === "unsolved" ? { open_only: true } : { status }) }
  const list = useOwnerList<Ticket>("/support/tickets", filters, { pageSize: 20, offsetName: "skip" })
  const opened = list.rows?.find((ticket) => ticket.id === openId)
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search tickets" />
        <FilterSelect label="State" all="All tickets" value={status} onChange={setStatus} options={[{ value: "unsolved", label: "Not solved yet" }, ...STATE_OPTIONS]} />
        <FilterSelect label="Priority" all="All priorities" value={priority} onChange={setPriority} options={PRIORITY_OPTIONS} />
        <div className="sm:ml-auto"><PrimaryButton onClick={() => setCreating(true)}>New ticket</PrimaryButton></div>
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="Tickets" columns={COLUMNS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} onOpen={(ticket) => setOpenId(ticket.id)}
          empty={status === "unsolved" && !filters.search && !priority
            ? <Empty title="Every ticket is solved">Write one down here when a customer calls or emails with a problem.</Empty>
            : <Empty title="No ticket matches">Try another search or state.</Empty>}
        />
      </Panel>
      {opened && <TicketDrawer key={opened.id} ticket={opened} onClose={() => setOpenId(null)} />}
      {creating && <NewTicketDialog onClose={() => setCreating(false)} />}
    </>
  )
}
