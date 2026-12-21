"use client"

import { useOwnerData } from "@/components/owner/data"
import { duration, milliseconds, number } from "@/components/owner/format"
import { SystemHealth } from "@/components/owner/home/SystemHealth"
import { Details, Empty, Loading, OwnerPage, Panel, Problem, RefreshButton, StatStrip, Status } from "@/components/owner/ui"

interface Monitoring {
  uptime_seconds: number; active_connections: number | null; error_rate: number; cpu_percent: number; memory_percent: number
  api_latency_ms: number | null; alerts: { id: string; message: string }[]
}

const high = (percent: number | undefined) => (percent !== undefined && percent >= 90 ? "bad" : undefined)

export default function MonitoringPage() {
  const { data: m, error, refetch } = useOwnerData<Monitoring>("/admin/monitoring", undefined, { every: 15_000 })
  return (
    <OwnerPage
      title="Monitoring" description="The server and everything it needs to work. The numbers update every 15 seconds."
      actions={<RefreshButton />}
    >
      <StatStrip
        loading={!m} error={!m && error} onRetry={refetch}
        stats={[
          { label: "Processor", value: m && `${number(m.cpu_percent)}%`, tone: high(m?.cpu_percent) },
          { label: "Memory", value: m && `${number(m.memory_percent)}%`, tone: high(m?.memory_percent) },
          { label: "Average answer time", value: milliseconds(m?.api_latency_ms) },
          { label: "Server errors", value: m && `${number(m.error_rate)}%`, note: "Of all requests", tone: m && m.error_rate >= 5 ? "bad" : undefined },
        ]}
      />
      <SystemHealth />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Warnings" flush>
          {!m ? (error ? <Problem error={error} onRetry={refetch} /> : <div className="px-4 py-3"><Loading rows={2} /></div>) : m.alerts.length ? (
            <ul className="divide-y divide-border text-sm">
              {m.alerts.map((alert) => <li key={alert.id} className="px-4 py-3"><Status tone="warn">{alert.message}</Status></li>)}
            </ul>
          ) : <Empty title="No warnings">You see one here when the processor or memory is above 90%, or more than 5% of requests fail.</Empty>}
        </Panel>
        <Panel title="Server">
          <Details items={[
            ["Running for", duration(m && m.uptime_seconds / 60)],
            ["Database connections", m?.active_connections == null ? "Not known" : `${number(m.active_connections)} in use`],
          ]} />
        </Panel>
      </div>
    </OwnerPage>
  )
}
