"use client"

import { useQuery } from "@tanstack/react-query"
import api from "@/lib/api"
import { Loading, Panel, Problem } from "../../ui"
import type { DatasetDetails } from "./dataset"

interface Insights { executive_summary: string; kpis: string[]; anomalies: string[]; opportunities: string[] }

function Findings({ title, items, none }: { title: string; items: string[] | undefined; none: string }) {
  return (
    <Panel title={title}>
      {items?.length ? (
        <ul className="list-disc space-y-2 pl-4 text-sm text-foreground marker:text-muted-foreground">
          {items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{none}</p>}
    </Panel>
  )
}

/** Every answer costs AI tokens, so it is asked once and "Refresh" does not ask again. */
export function Summary({ dataset }: { dataset: DatasetDetails }) {
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["dataset-summary", dataset.id],
    queryFn: async () => (await api.get<{ data: Insights }>(`/tenant-datasets/${dataset.id}/insights`)).data.data,
    staleTime: Infinity, retry: false,
  })
  if (!data) {
    return (
      <Panel title="AI summary" description="AI reads the dataset. This takes a few seconds.">
        {error && !isFetching ? <Problem error={error} onRetry={refetch} /> : <Loading rows={5} />}
      </Panel>
    )
  }
  return (
    <div className="space-y-6">
      <Panel title="AI summary" description="Written by AI. Check important facts in the data itself.">
        <p className="max-w-3xl whitespace-pre-line text-sm leading-6 text-foreground">{data.executive_summary || "The AI gave no summary."}</p>
      </Panel>
      <div className="grid gap-6 lg:grid-cols-3">
        <Findings title="What stands out" items={data.kpis} none="Nothing was reported." />
        <Findings title="Unusual values" items={data.anomalies} none="The AI did not report any." />
        <Findings title="Ideas" items={data.opportunities} none="The AI did not suggest any." />
      </div>
    </div>
  )
}
