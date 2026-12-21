"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useDebounced, useOwnerAction, useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago } from "../format"
import { Empty, FormDialog, Panel, QuietButton, SearchField } from "../ui"

interface Session {
  id: string; name: string | null; email: string; organization: string | null; device: string | null; os: string | null
  browser: string | null; ip_address: string | null; location: string | null; last_active_at: string
}

export function Sessions() {
  const [search, setSearch] = useState("")
  const [ending, setEnding] = useState<Session | null>(null)
  const wanted = useDebounced(search.trim())
  const list = useOwnerList<Session>("/owner/security/sessions", { search: wanted }, { pageSize: 20 })
  const end = useOwnerAction(
    (session: Session) => api.delete(`/owner/security/sessions/${session.id}`),
    { done: "The session is ended.", onDone: () => setEnding(null) },
  )
  const columns: Column<Session>[] = [
    { key: "who", header: "Person", cell: (s) => <TwoLines first={s.name || s.email} second={s.organization ?? "This platform"} /> },
    { key: "device", header: "Device", cell: (s) => <TwoLines first={[s.browser, s.os].filter(Boolean).join(" on ") || s.device || "Not known"} second={[s.ip_address, s.location].filter(Boolean).join(", ")} />, hideBelow: "sm" },
    { key: "last", header: "Last active", align: "right", cell: (s) => ago(s.last_active_at), hideBelow: "md" },
    { key: "actions", header: "Actions", align: "right", cell: (s) => <QuietButton size="sm" onClick={() => setEnding(s)}>End session</QuietButton> },
  ]
  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Search name or email" />
      <Panel flush className="border-t-0">
        <DataTable
          label="Open sessions" columns={columns} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} empty={<Empty title={wanted ? "No session matches" : "Nobody is signed in"} />}
        />
      </Panel>
      {ending && (
        <FormDialog
          open onClose={() => setEnding(null)} danger busy={end.isPending} onSubmit={() => end.mutate(ending)}
          title={`End the session of ${ending.name || ending.email}?`} submit="End session" description="They are signed out on that device and have to sign in again."
        />
      )}
    </>
  )
}
