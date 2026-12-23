"use client"

import { useState } from "react"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useHome } from "../access"
import { TimeChart } from "../charts"
import { useOwnerData, type Page } from "../data"
import { number } from "../format"
import { Empty, FilterSelect, Loading, OwnerPage, PageLink, Panel, Problem, RefreshButton, StatStrip, Status } from "../ui"

interface Kpi { id: string; title: string; value: string; previous_value?: string | null; percentage_change?: number | null }
type Point = { date: string; value: number }
interface Trend { id: string; title: string; metric: string; data: Point[] }
interface Group { id: string; name: string; value: number; contribution: number }
interface Performance { dimension: string; items: Group[] }
interface Unusual { id: string; metric: string; expected_value: number; actual_value: number; severity: "high" | "medium" | "low"; possible_explanation: string }

// The workspace totals, in plain words
const PLAIN: Record<string, string> = { "Total Records": "Rows", "Total Attributes": "Columns", "Avg Quality Score": "Average data quality" }

function kpiNote(kpi: Kpi) {
  if (kpi.percentage_change == null) return undefined
  const way = kpi.percentage_change === 0 ? "Same as" : `${number(Math.abs(kpi.percentage_change))}% ${kpi.percentage_change > 0 ? "more" : "less"} than`
  return `Last month: ${way} the month before${kpi.previous_value ? ` (${kpi.previous_value})` : ""}`
}

/** Numbers worked out from every row of the files in the open workspace. The same page for every role. */
export function TeamAnalytics() {
  const home = useHome()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const [chosen, setChosen] = useState("")
  const list = useOwnerData<Page<{ id: string; name: string; status: string }>>(
    "/tenant-datasets/", { limit: 100, workspace_id: workspace?.id }, { enabled: !!workspace },
  )
  const ready = list.data?.data.filter((d) => d.status === "ready") ?? []
  // A dataset from another workspace is not offered here
  const datasetId = ready.some((d) => d.id === chosen) ? chosen : ""
  const params = { workspace_id: workspace?.id, dataset_id: datasetId || undefined }
  const on = { enabled: !!workspace && !!list.data }

  const kpis = useOwnerData<{ kpis: Kpi[] }>("/tenant-analytics/kpis", params, on)
  const trends = useOwnerData<{ trends: Trend[] }>("/tenant-analytics/trends", params, on)
  const groups = useOwnerData<{ performances: Performance[] }>("/tenant-analytics/performance", params, on)
  const unusual = useOwnerData<{ anomalies: Unusual[] }>("/tenant-analytics/anomalies", params, on)

  const trend = trends.data?.trends[0]
  const byRow = trend?.title.endsWith("first 50 rows")
  const byMonth = !!datasetId && !byRow
  const points = trend?.data.map((p): Record<string, string | number> => ({ [byMonth ? "month" : "date"]: p.date, value: p.value }))
  const k = kpis.data?.kpis

  const picker = (
    <FilterSelect
      label="Dataset" value={datasetId} onChange={setChosen} all="All datasets"
      options={ready.map((d) => ({ value: d.id, label: d.name }))}
    />
  )

  if (!workspace) {
    return (
      <OwnerPage title="Analytics">
        <Panel><Empty title="Choose a workspace">Pick a workspace at the top of the menu to see its numbers.</Empty></Panel>
      </OwnerPage>
    )
  }

  if (list.data && !ready.length) {
    return (
      <OwnerPage title="Analytics" description={`Numbers from the files in ${workspace.name}.`} actions={<RefreshButton />}>
        <Panel>
          <Empty title="No datasets ready yet" action={<PageLink href={`${home}/datasets`}>Go to datasets</PageLink>}>
            Once a file in this workspace has been read, its numbers show here.
          </Empty>
        </Panel>
      </OwnerPage>
    )
  }

  return (
    <OwnerPage
      title="Analytics"
      description={datasetId
        ? "Worked out from every row of this file. Totals add up each number column."
        : `What is in the files of ${workspace.name}. Pick a dataset to see its own numbers.`}
      actions={<>{picker}<RefreshButton /></>}
    >
      {kpis.error && !k ? (
        <Panel><Problem error={kpis.error} onRetry={kpis.refetch} /></Panel>
      ) : k && !k.length ? (
        <Panel><Empty title="No numbers to add up">This file has no number columns.</Empty></Panel>
      ) : !k ? (
        <Panel><Loading rows={2} /></Panel>
      ) : (
        <StatStrip stats={k.slice(0, 4).map((kpi) => ({ label: PLAIN[kpi.title] ?? kpi.title, value: kpi.value, note: kpiNote(kpi) }))} />
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel
          title={trend?.title === "Data Volume Growth" ? "Rows over time" : trend?.title ?? "Over time"}
          description={byRow ? "This file has no dates, so the first rows are shown in order." : byMonth ? "Total per month" : "Rows in the workspace as files were added"}
        >
          {points?.length === 1 ? (
            <Empty title="Only one day so far">All files were added on the same day, so there is no change to show yet.</Empty>
          ) : <TimeChart
            label={trend?.title ?? "Over time"} x={byMonth ? "month" : "date"} plain={byRow}
            data={trends.data ? points ?? [] : undefined} error={trends.error} onRetry={trends.refetch}
            series={[{ key: "value", name: trend?.metric ?? "Value" }]} kind={byRow ? "bar" : "area"}
            empty="Nothing to show over time."
          />}
        </Panel>

        <Panel title="Unusual values" description="Far from the average of their column" flush>
          {unusual.data ? (
            unusual.data.anomalies.length ? (
              <ul className="divide-y divide-border">
                {unusual.data.anomalies.map((a) => (
                  <li key={a.id} className="space-y-1 px-4 py-3 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 font-medium text-foreground">{a.metric}</p>
                      <Status tone={a.severity === "high" ? "bad" : "warn"}>{a.severity === "high" ? "Very far" : "Far"}</Status>
                    </div>
                    <p className="tabular-nums text-muted-foreground">
                      {number(a.actual_value)} where the average is {number(a.expected_value)}
                    </p>
                    <p className="text-muted-foreground">{a.possible_explanation}</p>
                  </li>
                ))}
              </ul>
            ) : <Empty title="Nothing unusual">No value is more than 3 standard deviations from its column&apos;s average.</Empty>
          ) : unusual.error ? <Problem error={unusual.error} onRetry={unusual.refetch} /> : <div className="px-4 py-3"><Loading rows={3} /></div>}
        </Panel>
      </div>

      {groups.error && !groups.data ? (
        <Panel><Problem error={groups.error} onRetry={groups.refetch} /></Panel>
      ) : !groups.data ? (
        <Panel><Loading /></Panel>
      ) : groups.data.performances.length ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {groups.data.performances.map((p) => (
            <Panel key={p.dimension} title={`Biggest groups: ${p.dimension}`} description="Share of the whole file" flush>
              <ul className="divide-y divide-border">
                {p.items.map((g) => (
                  <li key={g.id} className="space-y-1.5 px-4 py-2.5 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-foreground">{g.name}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {number(g.value)} <span className="text-foreground">{number(g.contribution)}%</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-muted" aria-hidden>
                      <div className="h-full bg-emerald-600 dark:bg-emerald-500" style={{ width: `${Math.min(100, g.contribution)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      ) : null}
    </OwnerPage>
  )
}
