"use client"

import { useState } from "react"
import Link from "next/link"
import { useOwnerData } from "../data"
import { ago } from "../format"
import { Empty, Loading, Panel, Problem, QuietButton, Status, type Tone } from "../ui"

interface AttentionItem {
  id: string
  severity: "critical" | "warning" | "info"
  title: string
  detail: string
  href: string
  created_at: string | null
}

const SEVERITY: Record<AttentionItem["severity"], { tone: Tone; label: string }> = {
  critical: { tone: "bad", label: "Urgent" },
  warning: { tone: "warn", label: "Check" },
  info: { tone: "neutral", label: "To do" },
}

const FIRST = 6

/** Real problems and unanswered requests. Each line leads to the page where it is solved. */
export function Attention() {
  const { data, error, refetch } = useOwnerData<{ data: AttentionItem[] }>("/owner/analytics/attention")
  return (
    <Panel title="Needs attention" flush>
      {data ? <Items items={data.data} /> : error ? <Problem error={error} onRetry={refetch} /> : <div className="px-4 py-3"><Loading /></div>}
    </Panel>
  )
}

function Items({ items }: { items: AttentionItem[] }) {
  const [all, setAll] = useState(false)
  if (!items.length) return <Empty title="Nothing needs you right now">Failed payments, urgent tickets, failed backups and customer requests show up here.</Empty>
  const hidden = items.length - FIRST
  return (
    <>
      <ul className="divide-y divide-border">
        {(all ? items : items.slice(0, FIRST)).map((item) => (
          <li key={item.id}>
            <Link href={item.href} className="grid gap-x-4 gap-y-0.5 px-4 py-3 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted sm:grid-cols-[5rem_minmax(0,1fr)_auto] dark:hover:bg-white/5">
              <Status tone={SEVERITY[item.severity].tone}>{SEVERITY[item.severity].label}</Status>
              <span className="min-w-0">
                <span className="block font-medium text-foreground">{item.title}</span>
                <span className="block wrap-break-word text-muted-foreground">{item.detail}</span>
              </span>
              {item.created_at && <span className="text-muted-foreground">{ago(item.created_at)}</span>}
            </Link>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <div className="border-t border-border px-4 py-3">
          <QuietButton onClick={() => setAll(!all)}>{all ? "Show less" : `Show ${hidden} more`}</QuietButton>
        </div>
      )}
    </>
  )
}
