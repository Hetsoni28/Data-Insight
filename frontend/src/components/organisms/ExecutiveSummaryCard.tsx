"use client"

import { useQuery } from "@tanstack/react-query"
import api from "@/lib/api"
import { Skeleton } from "@/components/ui/skeleton"
import { Sparkles } from "lucide-react"

export function ExecutiveSummaryCard() {
  const { data: health, isLoading: healthLoading } = useQuery({
    queryKey: ['owner-revenue-health'],
    queryFn: async () => {
      const res = await api.get('/owner/billing/analytics/health')
      return res.data
    }
  })

  if (healthLoading) {
    return <Skeleton className="h-48 w-full rounded-xl" />
  }

  if (!health?.metrics) return null

  const m = health.metrics
  const money = (value: number) => `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`

  return (
    <div className="relative overflow-hidden rounded-xl bg-[#0A3A2A] border border-emerald-500/30 p-6 shadow-2xl">
      {/* Background decoration */}
      <div className="absolute top-0 right-0 p-12 opacity-10 pointer-events-none">
        <Sparkles className="w-48 h-48 text-white" />
      </div>

      <div className="relative z-10 flex flex-col md:flex-row gap-6 items-start md:items-center justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-3">
            <div className="p-1.5 bg-emerald-500/20 rounded-md border border-emerald-500/30 text-emerald-300">
              <Sparkles className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-bold text-emerald-300 uppercase tracking-widest">Executive Summary</h2>
          </div>
          <h3 className="text-2xl sm:text-3xl font-bold text-white mb-2 tracking-tight">
            Platform financial health is <span className="text-emerald-400">{health.status}</span>.
          </h3>
          <p className="text-emerald-100/80 leading-relaxed max-w-3xl">
            {m.paying_organizations} of {m.active_organizations} active organizations have a paid plan,
            and {m.new_organizations_30d} joined in the last 30 days. Paid invoices in that period
            add up to {money(m.revenue_30d)}, against {money(m.ai_cost_30d)} of AI costs.
          </p>
        </div>

        <div className="flex flex-col gap-3 min-w-[200px] shrink-0 w-full md:w-auto">
          {[
            { label: "Monthly revenue (MRR)", value: money(m.mrr) },
            { label: "Paid in 30 days", value: money(m.revenue_30d) },
            { label: "Health score", value: `${health.score}/100` },
          ].map(row => (
            <div key={row.label} className="bg-white/5 border border-white/10 rounded-lg p-3 flex items-center justify-between gap-4">
              <span className="text-sm font-medium text-emerald-100/80">{row.label}</span>
              <span className="text-emerald-400 font-bold">{row.value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
