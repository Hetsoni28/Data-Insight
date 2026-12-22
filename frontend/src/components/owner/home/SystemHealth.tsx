"use client"

import { useOwnerData } from "../data"
import { Loading, Panel, Problem, Status, type Tone } from "../ui"

interface Part {
  id: string
  name: string
  status: "operational" | "down" | "not_configured"
  detail: string
}

const STATES: Record<Part["status"], { tone: Tone; label: string }> = {
  operational: { tone: "good", label: "Works" },
  down: { tone: "bad", label: "Down" },
  not_configured: { tone: "warn", label: "Not set up" },
}

/** Every part the product needs, checked again each minute. */
export function SystemHealth() {
  const { data, error, refetch } = useOwnerData<{ data: Part[] }>("/owner/health", undefined, { every: 60_000 })
  return (
    <Panel title="System status" flush>
      {data ? (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-5 px-4 py-4 text-sm sm:gap-x-8 lg:grid-cols-4">
          {data.data.map((part) => (
            <li key={part.id} className="min-w-0">
              <span className="block font-medium text-foreground">{part.name}</span>
              <Status tone={STATES[part.status].tone}>{STATES[part.status].label}</Status>
              <span className="block text-muted-foreground">{part.detail}</span>
            </li>
          ))}
        </ul>
      ) : error ? <Problem error={error} onRetry={refetch} /> : <div className="px-4 py-3"><Loading rows={3} /></div>}
    </Panel>
  )
}
