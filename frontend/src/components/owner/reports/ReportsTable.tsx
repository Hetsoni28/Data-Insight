"use client"

import { useState } from "react"
import api from "@/lib/api"
import { downloadBlob } from "@/lib/download"
import { ReportService } from "@/lib/report.service"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useDebounced, useOwnerAction, useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago } from "../format"
import { Empty, FormDialog, Panel, QuietButton, SearchField, Status } from "../ui"
import { kindName } from "./kinds"

interface Report { id: string; title: string; status: string; category: string; created_at: string }

const isBusy = (report: Report) => ["queued", "generating"].includes(report.status)

function State({ report }: { report: Report }) {
  if (isBusy(report)) return <Status tone="neutral">Being made</Status>
  if (report.status === "error") return <Status tone="bad">Failed</Status>
  if (report.status === "rejected") return <Status tone="bad">Rejected</Status>
  return <Status tone="good">{report.status === "approved" ? "Approved" : "Ready"}</Status>
}

export function ReportsTable({ onNew }: { onNew: () => void }) {
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const [search, setSearch] = useState("")
  const [deleting, setDeleting] = useState<Report | null>(null)
  const wanted = useDebounced(search.trim())
  const list = useOwnerList<Report>("/tenant-reports", { search: wanted, workspace_id: workspace?.id }, {
    offsetName: "skip", every: (page) => (page?.data.some(isBusy) ? 5_000 : false),
  })
  const download = useOwnerAction(
    async (report: Report) => {
      const file = await api.get(`/tenant-reports/${report.id}/download`, { responseType: "blob" })
      downloadBlob(file.data, `${report.title.replace(/[^\p{L}\p{N}_-]+/gu, "_")}.xlsx`)
    },
    { done: "The report is downloaded." },
  )
  const remove = useOwnerAction((report: Report) => ReportService.delete(report.id), { done: "The report is deleted.", onDone: () => setDeleting(null) })
  const columns: Column<Report>[] = [
    { key: "title", header: "Report", cell: (r) => <TwoLines first={r.title} second={kindName(r.category)} /> },
    { key: "state", header: "State", cell: (r) => <State report={r} /> },
    { key: "created", header: "Created", align: "right", cell: (r) => ago(r.created_at), hideBelow: "md" },
    {
      key: "actions", header: "Actions", align: "right", cell: (r) => (
        <span className="inline-flex gap-2">
          {!isBusy(r) && r.status !== "error" && <QuietButton size="sm" disabled={download.isPending} onClick={() => download.mutate(r)}>Download</QuietButton>}
          <QuietButton size="sm" className="max-sm:hidden" onClick={() => setDeleting(r)}>Delete</QuietButton>
        </span>
      ),
    },
  ]
  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Search reports" />
      <Panel flush className="border-t-0">
        <DataTable
          label="Reports" columns={columns} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch}
          empty={wanted ? <Empty title="No report matches">Try another search.</Empty> : (
            <Empty title="No reports yet" action={<QuietButton onClick={onNew}>Create a report</QuietButton>}>AI writes a report from one of your datasets. You download it as an Excel file.</Empty>
          )}
        />
      </Panel>
      {deleting && (
        <FormDialog
          open onClose={() => setDeleting(null)} danger busy={remove.isPending} onSubmit={() => remove.mutate(deleting)}
          title={`Delete ${deleting.title}?`} submit="Delete report" description="Everybody in your organization loses this report."
        />
      )}
    </>
  )
}
