"use client"

import { useParams } from "next/navigation"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan, useHome } from "../access"
import { useOwnerData } from "../data"
import { Loading, OwnerPage, PageLink, Panel, PrimaryLink, Problem, RefreshButton } from "../ui"
import type { SavedChart } from "./chart"
import { ChartEditor } from "./ChartEditor"
import { ChartsTable } from "./ChartsTable"

/** The saved charts of the open workspace, for every role that has charts. */
export function ChartsPage() {
  const home = useHome()
  const can = useCan()
  return (
    <OwnerPage
      title="Charts" description="Saved charts of the workspace that is open. Everybody in the workspace can see them."
      actions={<><RefreshButton />{can("DATASET_CREATE_DASHBOARD") && <PrimaryLink href={`${home}/charts/new`}>Create chart</PrimaryLink>}</>}
    >
      <ChartsTable />
    </OwnerPage>
  )
}

/** One chart, or a new one when the address ends in /new. */
export function ChartPage() {
  const { id } = useParams<{ id: string }>()
  const home = useHome()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const isNew = id === "new"
  const { data, error, refetch } = useOwnerData<SavedChart>(`/tenant-charts/${id}`, undefined, { enabled: !isNew && !!workspace })
  if (isNew) return <ChartEditor key="new" />
  if (data?.id === id) return <ChartEditor key={id} chart={data} />
  return (
    <OwnerPage title="Chart" description={<PageLink href={`${home}/charts`}>All charts</PageLink>}>
      <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>
    </OwnerPage>
  )
}
