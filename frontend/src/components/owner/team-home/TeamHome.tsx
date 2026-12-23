"use client"

import Link from "next/link"
import { useAuth } from "@/hooks/useAuth"
import { useCan, useHome } from "../access"
import { TimeChart } from "../charts"
import { useOwnerData } from "../data"
import { DatasetState } from "../datasets/DatasetsTable"
import { ago, bytes, compact, number, plan, plural } from "../format"
import { ReportState } from "../reports/ReportMenu"
import { Empty, Loading, OwnerPage, PageLink, Panel, PrimaryLink, Problem, RefreshButton, StatStrip } from "../ui"

interface Overview { organization_name: string; subscription_plan: string | null; max_storage_gb: number | null }
interface Kpis {
  active_users: number
  datasets: { total: number; new_30d: number }
  reports: { total: number; new_30d: number }
  dashboards: { total: number }
  storage_mb: number
  ai_requests: { total: number; previous_30d: number }
  reports_viewed_today: number
  downloads_count: number
  bookmarks_count: number
}
type Day = { full_date: string; ai_usage: number; reports: number }
interface RecentDataset { id: string; name: string; rows: number; columns: number; status: string; created_at: string }
interface RecentReport { id: string; title: string; type: string; status: string; created_at: string }

const MB = 1024 * 1024

function aiNote(k: Kpis) {
  const before = k.ai_requests.previous_30d
  if (!before) return "None in the 30 days before"
  return `${number(before)} in the 30 days before`
}

/** The first page for everyone in an organization. What it offers follows the person's permissions. */
export function TeamHome() {
  const home = useHome()
  const can = useCan()
  const me = useAuth().data
  const overview = useOwnerData<{ data: Overview }>("/tenant-dashboard/overview")
  const kpis = useOwnerData<{ data: Kpis }>("/tenant-dashboard/kpis")
  const days = useOwnerData<{ data: Day[] }>("/tenant-dashboard/charts")
  const datasets = useOwnerData<{ data: RecentDataset[] }>("/tenant-dashboard/datasets", { limit: 5 })
  const reports = useOwnerData<{ data: RecentReport[] }>("/tenant-dashboard/reports", { limit: 5 })

  const o = overview.data?.data
  const k = kpis.data?.data
  const first = me?.full_name?.trim().split(/\s+/)[0]
  const limit = o?.max_storage_gb ? `of ${number(o.max_storage_gb)} GB` : undefined

  return (
    <OwnerPage
      title={first ? `Welcome back, ${first}` : "Home"}
      description={o ? [o.organization_name, o.subscription_plan && `${plan(o.subscription_plan)} plan`].filter(Boolean).join(", ") : undefined}
      actions={<><RefreshButton />{can("DATASET_UPLOAD") && <PrimaryLink href={`${home}/upload-dataset`}>Upload a file</PrimaryLink>}</>}
    >
      <StatStrip
        loading={!k} error={!k && kpis.error} onRetry={kpis.refetch}
        stats={[
          { label: "Datasets", value: number(k?.datasets.total), note: k && `${number(k.datasets.new_30d)} new in 30 days` },
          { label: "Reports", value: number(k?.reports.total), note: k && `${number(k.reports.new_30d)} new in 30 days` },
          { label: "Dashboards", value: number(k?.dashboards.total) },
          { label: "AI requests, 30 days", value: compact(k?.ai_requests.total), note: k && aiNote(k) },
          { label: "Stored", value: k ? bytes(k.storage_mb * MB) : undefined, note: limit },
          { label: "People", value: number(k?.active_users), note: k && "Active accounts" },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel title="Last 30 days" description="AI requests and reports made per day, whole organization">
          <TimeChart
            label="AI requests and reports per day" x="full_date" data={days.data?.data} error={days.error} onRetry={days.refetch}
            series={[{ key: "ai_usage", name: "AI requests" }, { key: "reports", name: "Reports" }]} kind="bar"
            empty="No AI requests or reports in the last 30 days."
          />
        </Panel>
        <Panel title="Your activity" description="Only what you did">
          {k ? (
            <dl className="space-y-3 text-sm">
              {[
                ["Reports opened today", k.reports_viewed_today],
                ["Reports downloaded", k.downloads_count],
                ["Saved reports", k.bookmarks_count],
              ].map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 border-b border-border pb-3 last:border-0 last:pb-0">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{number(value as number)}</dd>
                </div>
              ))}
            </dl>
          ) : kpis.error ? <Problem error={kpis.error} onRetry={kpis.refetch} /> : <Loading rows={3} />}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Newest datasets" flush actions={<PageLink href={`${home}/datasets`}>All datasets</PageLink>}>
          {datasets.data ? (
            datasets.data.data.length ? (
              <ul className="divide-y divide-border">
                {datasets.data.data.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`${home}/datasets/${d.id}`}
                      className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-foreground">{d.name}</span>
                        <span className="block text-muted-foreground">
                          {[d.rows ? plural(d.rows, "row") : null, d.columns ? plural(d.columns, "column") : null, ago(d.created_at)].filter(Boolean).join(", ")}
                        </span>
                      </span>
                      <DatasetState status={d.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty
                title="No datasets yet"
                action={can("DATASET_UPLOAD") ? <PrimaryLink href={`${home}/upload-dataset`}>Upload a file</PrimaryLink> : undefined}
              >
                {can("DATASET_UPLOAD") ? "Upload a spreadsheet or CSV to start." : "Files your team uploads are listed here."}
              </Empty>
            )
          ) : datasets.error ? <Problem error={datasets.error} onRetry={datasets.refetch} /> : <div className="px-4 py-3"><Loading /></div>}
        </Panel>

        <Panel title="Newest reports" flush actions={<PageLink href={`${home}/reports`}>All reports</PageLink>}>
          {reports.data ? (
            reports.data.data.length ? (
              <ul className="divide-y divide-border">
                {reports.data.data.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground">{r.title}</span>
                      <span className="block text-muted-foreground">{ago(r.created_at)}</span>
                    </span>
                    <ReportState report={{ id: r.id, title: r.title, status: r.status, category: r.type, created_at: r.created_at }} />
                  </li>
                ))}
              </ul>
            ) : <Empty title="No reports yet">Reports made from your datasets are listed here.</Empty>
          ) : reports.error ? <Problem error={reports.error} onRetry={reports.refetch} /> : <div className="px-4 py-3"><Loading /></div>}
        </Panel>
      </div>
    </OwnerPage>
  )
}
