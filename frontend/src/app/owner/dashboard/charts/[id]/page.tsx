"use client"

import { useParams } from "next/navigation"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useOwnerData } from "@/components/owner/data"
import type { SavedChart } from "@/components/owner/saved-charts/chart"
import { ChartEditor } from "@/components/owner/saved-charts/ChartEditor"
import { Loading, OwnerPage, PageLink, Panel, Problem } from "@/components/owner/ui"

export default function ChartPage() {
  const { id } = useParams<{ id: string }>()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const isNew = id === "new"
  const { data, error, refetch } = useOwnerData<SavedChart>(`/tenant-charts/${id}`, undefined, { enabled: !isNew && !!workspace })
  if (isNew) return <ChartEditor key="new" />
  if (data?.id === id) return <ChartEditor key={id} chart={data} />
  return (
    <OwnerPage title="Chart" description={<PageLink href="/owner/dashboard/charts">All charts</PageLink>}>
      <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>
    </OwnerPage>
  )
}
