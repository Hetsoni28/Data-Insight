"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { DatasetService } from "@/lib/dataset.service"
import { useAuth } from "@/hooks/useAuth"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan, useHome } from "../access"
import { useDebounced, useOwnerAction, useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, bytes, number } from "../format"
import { Empty, FormDialog, PageLink, Panel, QuietButton, SearchField, Status } from "../ui"

interface Dataset {
  id: string; name: string; description: string | null; file_type: string; file_size_bytes: number | null; status: string
  row_count: number | null; column_count: number | null; data_quality_score: number | null; updated_at: string; owner: { id: string | null; name: string }
}

export const BUSY = ["uploading", "profiling"]

export function DatasetState({ status }: { status: string }) {
  if (BUSY.includes(status)) return <Status tone="neutral">Being read</Status>
  return status === "error" ? <Status tone="bad">Failed</Status> : <Status tone="good">Ready</Status>
}

export function DatasetsTable() {
  const home = useHome()
  const can = useCan()
  const me = useAuth().data?.id
  // The server decides again; this only hides a button that would be refused
  const mayDelete = (d: Dataset) => can("DATASET_DELETE") || (can("DATASET_DELETE_OWN") && !!me && d.owner.id === me)
  const router = useRouter()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const [search, setSearch] = useState("")
  const [deleting, setDeleting] = useState<Dataset | null>(null)
  const wanted = useDebounced(search.trim())
  const list = useOwnerList<Dataset>("/tenant-datasets/", { search: wanted, workspace_id: workspace?.id }, {
    offsetName: "skip", every: (page) => (page?.data.some((d) => BUSY.includes(d.status)) ? 5_000 : false),
  })
  const remove = useOwnerAction((dataset: Dataset) => DatasetService.delete(dataset.id), {
    done: (_result, dataset) => `${dataset.name} is deleted.`, onDone: () => setDeleting(null),
  })
  const columns: Column<Dataset>[] = [
    { key: "name", header: "Dataset", cell: (d) => <TwoLines first={d.name} second={d.description || `${d.file_type.toUpperCase()}, ${bytes(d.file_size_bytes)}`} /> },
    { key: "state", header: "State", cell: (d) => <DatasetState status={d.status} />, hideBelow: "sm" },
    { key: "rows", header: "Rows", align: "right", cell: (d) => number(d.row_count) },
    { key: "columns", header: "Columns", align: "right", cell: (d) => number(d.column_count), hideBelow: "lg" },
    { key: "quality", header: "Data quality", align: "right", cell: (d) => (d.data_quality_score == null ? "—" : `${number(d.data_quality_score)}%`), hideBelow: "md" },
    { key: "by", header: "Uploaded by", cell: (d) => d.owner.name, hideBelow: "xl" },
    { key: "updated", header: "Changed", align: "right", cell: (d) => ago(d.updated_at), hideBelow: "lg" },
    { key: "actions", header: "Actions", align: "right", cell: (d) => (mayDelete(d) ? <QuietButton size="sm" onClick={() => setDeleting(d)} aria-label={`Delete ${d.name}`}>Delete</QuietButton> : null), hideBelow: "sm" },
  ]
  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Search datasets" />
      <Panel flush className="border-t-0">
        <DataTable
          label="Datasets" columns={can("DATASET_DELETE") || can("DATASET_DELETE_OWN") ? columns : columns.filter((c) => c.key !== "actions")} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} onOpen={(d) => router.push(`${home}/datasets/${d.id}`)}
          empty={wanted ? <Empty title="No dataset matches">Try another search.</Empty> : (
            can("DATASET_UPLOAD") ? (
              <Empty title="No datasets yet" action={<PageLink href={`${home}/upload-dataset`}>Upload a dataset</PageLink>}>Upload a CSV, Excel, JSON or Parquet file to work with it.</Empty>
            ) : <Empty title="No datasets yet">When someone in this workspace uploads a file, it shows up here.</Empty>
          )}
        />
      </Panel>
      {deleting && (
        <FormDialog
          open onClose={() => setDeleting(null)} danger busy={remove.isPending} onSubmit={() => remove.mutate(deleting)}
          title={`Delete ${deleting.name}?`} submit="Delete dataset" description="Charts and reports that use it can no longer read its data. This cannot be undone here."
        />
      )}
    </>
  )
}
