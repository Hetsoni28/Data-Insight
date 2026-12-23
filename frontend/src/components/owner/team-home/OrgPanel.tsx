"use client"

import Link from "next/link"
import type { BillingUsage, UsageMeterData } from "@/lib/billing.service"
import { useHome } from "../access"
import { useOwnerData } from "../data"
import { bytes, compact, number, plan } from "../format"
import { Loading, Meter, Panel, Problem } from "../ui"

function Row({ label, href, value, meter }: { label: string; href: string; value: string; meter?: UsageMeterData }) {
  return (
    <li>
      <Link
        href={href}
        className="block space-y-1.5 px-4 py-2.5 text-sm hover:bg-muted/50 focus-visible:-outline-offset-2"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-foreground">{label}</span>
          <span className="tabular-nums text-muted-foreground">{value}</span>
        </span>
        {meter && meter.limit != null && <Meter percent={meter.pct} label={`${label}: ${number(meter.pct)}% used`} />}
      </Link>
    </li>
  )
}

const of = (meter: UsageMeterData, show: (value: number) => string) =>
  `${show(meter.used)} of ${meter.limit == null ? "unlimited" : show(meter.limit)}`

/** For organization admins: seats, invitations and plan limits, each leading to the page where it is changed. */
export function OrgPanel({ planName }: { planName?: string | null }) {
  const home = useHome()
  const usage = useOwnerData<BillingUsage>("/org/billing/usage")
  const team = useOwnerData<{ data: { pending_invitations: number } }>("/tenant-team/stats")
  const u = usage.data
  const waiting = team.data?.data.pending_invitations

  return (
    <Panel title="Your organization" description="The whole organization, all workspaces" flush>
      {u ? (
        <ul className="divide-y divide-border">
          <Row label="People" href={`${home}/team`} value={of(u.members, number)} meter={u.members} />
          <Row
            label="Invitations waiting" href={`${home}/team?tab=invitations`}
            value={waiting == null ? "…" : number(waiting)}
          />
          <Row label="Stored" href={`${home}/billing`} value={of(u.storage, (gb) => bytes(gb * 1024 ** 3))} meter={u.storage} />
          <Row label="AI tokens this month" href={`${home}/billing`} value={of(u.aiTokens, compact)} meter={u.aiTokens} />
          {planName && <Row label="Plan" href={`${home}/billing?tab=plans`} value={plan(planName)} />}
        </ul>
      ) : usage.error ? <Problem error={usage.error} onRetry={usage.refetch} /> : <div className="px-4 py-3"><Loading rows={4} /></div>}
    </Panel>
  )
}
