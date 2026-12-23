"use client"

import { useState } from "react"
import type { ArtifactData } from "@/lib/ai.service"
import { TimeChart } from "../charts"
import { number } from "../format"
import { Markdown } from "../Markdown"
import type { TeamMessage } from "./useTeamChat"

/** The key figures or the chart that the server calculated for an answer. */
function Result({ artifact }: { artifact: ArtifactData }) {
  const [showQuery, setShowQuery] = useState(false)
  const figures = artifact.kpi_metrics ?? []
  const x = artifact.x_key || "name"
  const y = artifact.y_key || "value"
  const rows = artifact.type === "chart"
    ? (artifact.data ?? []).map((row) => ({ name: String(row[x] ?? ""), value: Number(row[y]) || 0 }))
    : []
  const kind = artifact.chart_type === "line" ? "line" : artifact.chart_type === "area" ? "area" : "bar"

  return (
    <div className="mt-3 space-y-3">
      {figures.length > 0 && (
        <dl className="grid grid-cols-1 gap-px overflow-hidden border border-border bg-border sm:grid-cols-3">
          {figures.map((figure, index) => (
            <div key={index} className="bg-card px-3 py-2.5">
              <dt className="truncate text-xs text-muted-foreground">{figure.label || "Value"}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">{figure.value ?? "—"}</dd>
            </div>
          ))}
        </dl>
      )}
      {rows.length > 0 && (
        <figure className="border border-border p-3">
          <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium text-foreground">{artifact.title || "Result"}</span>
            {artifact.total_rows != null && artifact.total_rows > rows.length && (
              <span className="text-xs text-muted-foreground">First {number(rows.length)} of {number(artifact.total_rows)}</span>
            )}
          </figcaption>
          <TimeChart
            label={artifact.title || "Result"} x="name" plain data={rows} height={220} kind={kind}
            series={[{ key: "value", name: y.replace(/_/g, " ") }]} empty="Every value is zero."
          />
        </figure>
      )}
      {artifact.sql && (
        <div>
          <button
            type="button" onClick={() => setShowQuery(!showQuery)} aria-expanded={showQuery}
            className="text-xs text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:underline"
          >
            {showQuery ? "Hide how it was worked out" : "Show how it was worked out"}
          </button>
          {showQuery && <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap bg-muted p-3 font-mono text-xs text-foreground">{artifact.sql}</pre>}
        </div>
      )}
    </div>
  )
}

export function Answer({ message, onRetry }: { message: TeamMessage; onRetry?: () => void }) {
  if (message.role === "user") {
    return <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap wrap-break-word bg-muted px-4 py-2.5 text-sm text-foreground dark:bg-white/10">{message.content}</p>
  }
  if (message.failed) {
    return (
      <p role="alert" className="text-sm text-red-700 dark:text-red-400">
        {message.content}
        {onRetry && <button type="button" onClick={onRetry} className="ml-2 font-medium underline underline-offset-2">Try again</button>}
      </p>
    )
  }
  return (
    <div className="min-w-0">
      {message.content ? <Markdown>{message.content}</Markdown> : !message.artifact && (
        <p role="status" className="animate-pulse text-sm text-muted-foreground motion-reduce:animate-none">{message.status || "Thinking"}…</p>
      )}
      {message.artifact && <Result artifact={message.artifact} />}
    </div>
  )
}
