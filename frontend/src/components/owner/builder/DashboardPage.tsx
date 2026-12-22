"use client"

import { useEffect, useState } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { useHome } from "../access"
import { useOwnerData } from "../data"
import { Loading, OwnerPage, PageLink, Panel, Problem } from "../ui"
import { AiWaiting } from "./AiWaiting"
import { DashboardEditor } from "./DashboardEditor"
import type { Dashboard } from "./parts"

const isEmpty = (dashboard?: Dashboard) => !dashboard?.layout_json?.widgets?.length

/** One dashboard, for every role that has the builder. */
export function DashboardPage() {
  const { id } = useParams<{ id: string }>()
  const home = useHome()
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
    <OwnerPage title="Dashboard" description={<PageLink href={`${home}/builder`}>All dashboards</PageLink>}>
      <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>
    </OwnerPage>
  )
}
