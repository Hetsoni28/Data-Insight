"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { DashboardService } from "@/lib/services/dashboard.service"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan, useHome } from "../access"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, number } from "../format"
import { Empty, FormDialog, Panel, QuietButton, SearchField } from "../ui"

interface Row { id: string; name: string; description: string | null; widgets: unknown[]; updated_at: string }

export function DashboardsTable({ onNew }: { onNew: () => void }) {
  const home = useHome()
  const mayEdit = useCan()("DATASET_CREATE_DASHBOARD")
  const router = useRouter()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const [search, setSearch] = useState("")
  const [deleting, setDeleting] = useState<Row | null>(null)
  const { data, error, refetch } = useOwnerData<Row[]>("/tenant-dashboards", { workspace_id: workspace?.id }, { enabled: !!workspace })
  const remove = useOwnerAction((row: Row) => DashboardService.deleteDashboard(row.id), {
    done: (_result, row) => `${row.name} is deleted.`, onDone: () => setDeleting(null),
  })
  const wanted = search.trim().toLowerCase()
  const columns: Column<Row>[] = [
    { key: "name", header: "Dashboard", cell: (d) => <TwoLines first={d.name} second={d.description} />, sort: (d) => d.name },
    { key: "parts", header: "Parts", align: "right", cell: (d) => number(d.widgets.length), sort: (d) => d.widgets.length, hideBelow: "sm" },
    { key: "updated", header: "Changed", align: "right", cell: (d) => ago(d.updated_at), sort: (d) => d.updated_at, hideBelow: "sm" },
    ...(mayEdit ? [{ key: "actions", header: "Actions", align: "right" as const, cell: (d: Row) => <QuietButton size="sm" onClick={() => setDeleting(d)}>Delete</QuietButton> }] : []),
  ]
  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Search dashboards" />
      <Panel flush className="border-t-0">
        <DataTable
          key={wanted} label="Dashboards" columns={columns} rows={data?.filter((row) => row.name.toLowerCase().includes(wanted))} error={error} onRetry={refetch}
          onOpen={(row) => router.push(`${home}/builder/${row.id}`)} defaultSort={{ key: "updated", descending: true }}
          empty={wanted ? <Empty title="No dashboard matches">Try another search.</Empty> : (
            <Empty title="No dashboards yet" action={mayEdit && <QuietButton onClick={onNew}>Create a dashboard</QuietButton>}>A dashboard puts numbers, charts, tables and text from your datasets on one page.</Empty>
          )}
        />
      </Panel>
      {deleting && (
        <FormDialog
          open onClose={() => setDeleting(null)} danger busy={remove.isPending} onSubmit={() => remove.mutate(deleting)} submit="Delete dashboard"
          title={`Delete ${deleting.name}?`} description="Everybody in the workspace loses this dashboard. The datasets stay."
        />
      )}
    </>
  )
}
