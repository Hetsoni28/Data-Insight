"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan, useHome } from "../access"
import { useDebounced, useOwnerData, useOwnerList, type Page } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago } from "../format"
import { Empty, PageLink, Panel, QuietButton, SearchField } from "../ui"
import { inWords, isComplete } from "../visual/numbers"
import { kindName, kindOf, type SavedChart } from "./chart"
import { DeleteChart } from "./DeleteChart"

const shows = (chart: SavedChart) => {
  const choice = { ...chart.configuration_json, dataset_id: chart.dataset_id }
  return isComplete(kindOf(chart), choice) ? inWords(kindOf(chart), choice) : ""
}

export function ChartsTable() {
  const router = useRouter()
  const home = useHome()
  const mayEdit = useCan()("DATASET_CREATE_DASHBOARD")
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const [search, setSearch] = useState("")
  const [deleting, setDeleting] = useState<SavedChart | null>(null)
  const wanted = useDebounced(search.trim())
  const list = useOwnerList<SavedChart>("/tenant-charts/", { search: wanted, workspace_id: workspace?.id }, { offsetName: "skip", enabled: !!workspace })
  const datasets = useOwnerData<Page<{ id: string; name: string }>>("/tenant-datasets/", { limit: 100, workspace_id: workspace?.id })
  const columns: Column<SavedChart>[] = [
    { key: "name", header: "Chart", cell: (c) => <TwoLines first={c.name} second={c.description || shows(c)} /> },
    { key: "kind", header: "Kind", cell: kindName, hideBelow: "sm" },
    { key: "dataset", header: "Dataset", cell: (c) => datasets.data?.data.find((one) => one.id === c.dataset_id)?.name ?? "—", hideBelow: "md" },
    { key: "updated", header: "Changed", align: "right", cell: (c) => ago(c.updated_at), hideBelow: "md" },
    { key: "actions", header: "Actions", align: "right", cell: (c) => (mayEdit ? <QuietButton size="sm" onClick={() => setDeleting(c)} aria-label={`Delete ${c.name}`}>Delete</QuietButton> : null), hideBelow: "sm" },
  ]
  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Search charts" />
      <Panel flush className="border-t-0">
        <DataTable
          label="Charts" columns={columns} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} onOpen={(c) => router.push(`${home}/charts/${c.id}`)}
          empty={wanted ? <Empty title="No chart matches">Try another search.</Empty> : (
            <Empty title="No charts yet" action={mayEdit && <PageLink href={`${home}/charts/new`}>Create a chart</PageLink>}>Choose a dataset and what to calculate. The chart is saved with its settings and always shows the numbers of the file.</Empty>
          )}
        />
      </Panel>
      {deleting && <DeleteChart chart={deleting} onClose={() => setDeleting(null)} />}
    </>
  )
}
