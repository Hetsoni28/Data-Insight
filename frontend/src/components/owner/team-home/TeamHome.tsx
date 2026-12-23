"use client"

import Link from "next/link"
import { useAuth } from "@/hooks/useAuth"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan, useHome } from "../access"
import { TimeChart } from "../charts"
import { useOwnerData } from "../data"
import { BUSY, DatasetState } from "../datasets/DatasetsTable"
import { ago, compact, number, plan, plural } from "../format"
import { kindName } from "../reports/kinds"
import { ReportState } from "../reports/ReportMenu"
import { Empty, Loading, OwnerPage, PageLink, Panel, PrimaryLink, Problem, RefreshButton, StatStrip } from "../ui"
import { AskBox } from "./AskBox"
import { GetStarted } from "./GetStarted"
import { OrgPanel } from "./OrgPanel"

interface Overview { organization_name: string; subscription_plan: string | null }
interface Kpis {
  datasets: { total: number; new_30d: number }
  reports: { total: number; new_30d: number }
  dashboards: { total: number }
  ai_requests: { total: number; previous_30d: number }
  reports_viewed_today: number
  downloads_count: number
  bookmarks_count: number
}
type Day = { full_date: string; ai_usage: number; reports: number }
interface RecentDataset { id: string; name: string; rows: number; columns: number; status: string; quality: number | null; created_at: string }
interface RecentReport { id: string; title: string; type: string; status: string; created_at: string }

function aiNote(k: Kpis) {
  const before = k.ai_requests.previous_30d
  return `Whole organization. ${before ? `${number(before)} in the 30 days before` : "None in the 30 days before"}`
}

/** One line of a list on this page: a name, a line of facts, and a state only when it needs attention. */
function Row({ href, name, facts, state }: { href: string; name: string; facts: string; state?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50 focus-visible:-outline-offset-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-foreground" title={name}>{name}</span>
          <span className="block text-muted-foreground">{facts}</span>
        </span>
        {state}
      </Link>
    </li>
  )
}

/**
 * The first page for everyone in an organization. One page for every role: the ask box follows AI_CHAT,
 * upload follows DATASET_UPLOAD, and organization admins see their seats and limits instead of their own activity.
 */
export function TeamHome() {
  const home = useHome()
  const can = useCan()
  const me = useAuth().data
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const admin = home.startsWith("/organization-admin")
  // Datasets, reports and dashboards are counted in the open workspace; the server reads it from the request
  const inSpace = { workspace_id: workspace?.id }
  const on = { enabled: !!workspace }
  const overview = useOwnerData<{ data: Overview }>("/tenant-dashboard/overview")
  const kpis = useOwnerData<{ data: Kpis }>("/tenant-dashboard/kpis", inSpace, on)
  const days = useOwnerData<{ data: Day[] }>("/tenant-dashboard/charts", inSpace, on)
  const datasets = useOwnerData<{ data: RecentDataset[] }>("/tenant-dashboard/datasets", { ...inSpace, limit: 5 }, {
    ...on, every: (answer) => (answer?.data.some((d) => BUSY.includes(d.status)) ? 5_000 : false),
  })
  const reports = useOwnerData<{ data: RecentReport[] }>("/tenant-dashboard/reports", { ...inSpace, limit: 5 }, on)

  const o = overview.data?.data
  const k = kpis.data?.data
  const first = me?.full_name?.trim().split(/\s+/)[0]
  const space = workspace?.name
  // A workspace without any dataset gets the first steps instead of zeros and empty lists
  const fresh = k?.datasets.total === 0
  const totals = days.data?.data.reduce((sum, d) => ({ ai: sum.ai + d.ai_usage, reports: sum.reports + d.reports }), { ai: 0, reports: 0 })

  return (
    <OwnerPage
      title="Home"
      description={[first && `Welcome back, ${first}.`, o && [o.organization_name, o.subscription_plan && `${plan(o.subscription_plan)} plan`].filter(Boolean).join(" · ")].filter(Boolean).join(" ")}
      actions={
        <>
          {kpis.dataUpdatedAt > 0 && <span className="text-xs text-muted-foreground">Updated {ago(new Date(kpis.dataUpdatedAt).toISOString()).toLowerCase()}</span>}
          <RefreshButton />
        </>
      }
    >
      {fresh ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <GetStarted workspace={space} admin={admin} />
          {admin && <OrgPanel planName={o?.subscription_plan} />}
        </div>
      ) : (<>
      {can("AI_CHAT") && <AskBox workspace={space} />}

      <StatStrip
        loading={!k} error={!k && kpis.error} onRetry={kpis.refetch}
        stats={[
          { label: "Datasets", value: number(k?.datasets.total), note: k && `${number(k.datasets.new_30d)} new in 30 days`, href: `${home}/datasets` },
          { label: "Reports", value: number(k?.reports.total), note: k && `${number(k.reports.new_30d)} new in 30 days`, href: `${home}/reports` },
          { label: "Dashboards", value: number(k?.dashboards.total), note: space && `In ${space}`, href: home.startsWith("/viewer") ? undefined : `${home}/builder` },
          { label: "AI requests, 30 days", value: compact(k?.ai_requests.total), note: k && aiNote(k) },
        ]}
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel
          title="Last 30 days"
          description={totals ? `${plural(totals.ai, "AI request")} in the whole organization, ${plural(totals.reports, "report")} in ${space ?? "this workspace"}.` : "AI requests and reports per day."}
        >
          <TimeChart
            label="AI requests and reports per day" x="full_date" data={days.data?.data} error={days.error} onRetry={days.refetch} height={180}
            series={[{ key: "ai_usage", name: `AI requests (${number(totals?.ai)})` }, { key: "reports", name: `Reports (${number(totals?.reports)})` }]} kind="bar"
            empty="No AI requests or reports in the last 30 days."
          />
        </Panel>
        {admin ? <OrgPanel planName={o?.subscription_plan} /> : (
          <Panel title="Your activity" description="Only what you did">
            {k ? (
              k.reports_viewed_today + k.downloads_count + k.bookmarks_count === 0 ? (
                <Empty title="Nothing yet" action={<PageLink href={`${home}/reports`}>Open reports</PageLink>}>
                  Reports you open, download or save are counted here.
                </Empty>
              ) : (
                <dl className="space-y-3 text-sm">
                  {[
                    ["Reports opened today", k.reports_viewed_today],
                    ["Reports downloaded, all time", k.downloads_count],
                    ["Saved reports", k.bookmarks_count],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-baseline justify-between gap-4 border-b border-border pb-3 last:border-0 last:pb-0">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="font-semibold tabular-nums text-foreground">{number(value as number)}</dd>
                    </div>
                  ))}
                </dl>
              )
            ) : kpis.error ? <Problem error={kpis.error} onRetry={kpis.refetch} /> : <Loading rows={3} />}
          </Panel>
        )}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title="Newest datasets" flush actions={<PageLink href={`${home}/datasets`}>All datasets</PageLink>}>
          {datasets.data ? (
            datasets.data.data.length ? (
              <ul className="divide-y divide-border">
                {datasets.data.data.map((d) => (
                  <Row
                    key={d.id} href={`${home}/datasets/${d.id}`} name={d.name}
                    facts={[
                      d.rows ? plural(d.rows, "row") : null, d.columns ? plural(d.columns, "column") : null,
                      d.status === "ready" && d.quality != null ? `quality ${number(d.quality)}%` : null, ago(d.created_at),
                    ].filter(Boolean).join(", ")}
                    state={d.status === "ready" ? undefined : <DatasetState status={d.status} />}
                  />
                ))}
              </ul>
            ) : (
              <Empty
                title="No datasets yet"
                action={can("DATASET_UPLOAD") ? <PrimaryLink href={`${home}/upload-dataset`}>Upload dataset</PrimaryLink> : undefined}
              >
                {can("DATASET_UPLOAD") ? "Upload a spreadsheet or CSV to start." : "Datasets your team uploads are listed here."}
              </Empty>
            )
          ) : datasets.error ? <Problem error={datasets.error} onRetry={datasets.refetch} /> : <div className="px-4 py-3"><Loading /></div>}
        </Panel>

        <Panel title="Newest reports" flush actions={<PageLink href={`${home}/reports`}>All reports</PageLink>}>
          {reports.data ? (
            reports.data.data.length ? (
              <ul className="divide-y divide-border">
                {reports.data.data.map((r) => (
                  <Row
                    key={r.id} href={`${home}/reports?open=${r.id}`} name={r.title}
                    facts={`${kindName(r.type)}, ${ago(r.created_at)}`}
                    state={["ready", "approved"].includes(r.status) ? undefined : <ReportState report={{ id: r.id, title: r.title, status: r.status, category: r.type, created_at: r.created_at }} />}
                  />
                ))}
              </ul>
            ) : <Empty title="No reports yet">Reports made from your datasets are listed here.</Empty>
          ) : reports.error ? <Problem error={reports.error} onRetry={reports.refetch} /> : <div className="px-4 py-3"><Loading /></div>}
        </Panel>
      </div>
      </>)}
    </OwnerPage>
  )
}
