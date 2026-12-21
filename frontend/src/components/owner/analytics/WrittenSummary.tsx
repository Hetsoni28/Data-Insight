"use client"

import { useMutation } from "@tanstack/react-query"
import api from "@/lib/api"
import { errorText } from "@/components/owner/data"
import { dateTime } from "@/components/owner/format"
import { Loading, Panel, QuietButton } from "@/components/owner/ui"

interface Summary { summary: string; suggestions: string[]; model: string; created_at: string }

/** The numbers above in a few sentences. Costs an AI request, so only on demand. */
export function WrittenSummary() {
  const summary = useMutation({ mutationFn: async () => (await api.post<Summary>("/owner/analytics/summary")).data })
  return (
    <Panel
      title="Written summary"
      description="AI reads the numbers of this page and what needs attention, and writes them up. Check it against the numbers."
      actions={
        <QuietButton onClick={() => summary.mutate()} disabled={summary.isPending}>
          {summary.isPending ? "Writing…" : summary.data ? "Write it again" : "Write a summary"}
        </QuietButton>
      }
    >
      {summary.isPending ? <Loading rows={3} /> : summary.error ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">{errorText(summary.error)}</p>
      ) : summary.data ? (
        <div className="max-w-3xl space-y-3 text-sm leading-6 text-foreground">
          <p>{summary.data.summary}</p>
          {summary.data.suggestions.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">{summary.data.suggestions.map((text) => <li key={text}>{text}</li>)}</ul>
          )}
          <p className="text-muted-foreground">Written by {summary.data.model}, {dateTime(summary.data.created_at)}</p>
        </div>
      ) : null}
    </Panel>
  )
}
