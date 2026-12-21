"use client"

import { useEffect, useState } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { AiWaiting } from "@/components/owner/builder/AiWaiting"
import { DashboardEditor } from "@/components/owner/builder/DashboardEditor"
import type { Dashboard } from "@/components/owner/builder/parts"
import { useOwnerData } from "@/components/owner/data"
import { Loading, OwnerPage, PageLink, Panel, Problem } from "@/components/owner/ui"

const isEmpty = (dashboard?: Dashboard) => !dashboard?.layout_json?.widgets?.length

export default function DashboardPage() {
  const { id } = useParams<{ id: string }>()
  const byAi = useSearchParams().get("ai") === "1"
  // If AI adds nothing in two minutes, the empty dashboard opens
  const [patient, setPatient] = useState(byAi)
  useEffect(() => {
    const timer = setTimeout(() => setPatient(false), 120_000)
    return () => clearTimeout(timer)
  }, [])
  const { data, error, refetch } = useOwnerData<Dashboard>(`/tenant-dashboards/${id}`, undefined, {
    every: (loaded) => (patient && isEmpty(loaded) ? 3_000 : false),
  })
  if (data?.id === id) return patient && isEmpty(data) ? <AiWaiting name={data.name} /> : <DashboardEditor key={id} dashboard={data} />
  return (
    <OwnerPage title="Dashboard" description={<PageLink href="/owner/dashboard/builder">All dashboards</PageLink>}>
      <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>
    </OwnerPage>
  )
}
