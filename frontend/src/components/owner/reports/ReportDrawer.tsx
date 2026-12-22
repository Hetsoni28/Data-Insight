"use client"

import Link from "next/link"
import { useMutation } from "@tanstack/react-query"
import api from "@/lib/api"
import { useHome } from "../access"
import { errorText, useOwnerData } from "../data"
import { dateTime } from "../format"
import { Details, Drawer, DrawerSection, Loading, QuietButton } from "../ui"
import { kindName } from "./kinds"
import { DownloadMenu, isMade, ReportMenu, ReportState, useReportRights, type Report } from "./ReportMenu"

/** The parts of the AI notes, in the order they are shown. Missing parts are left out. */
const NOTES = [
  ["executive_summary", "Summary"],
  ["key_findings", "What stands out"],
  ["trends", "Trends"],
  ["anomalies", "Unusual values"],
  ["risks", "Risks"],
  ["opportunities", "Chances"],
  ["recommendations", "What to do"],
] as const

type Notes = Partial<Record<(typeof NOTES)[number][0], unknown>>

const texts = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((one): one is string => typeof one === "string" && !!one.trim()) : []

function NotesView({ notes }: { notes: Notes }) {
  const parts = NOTES.map(([key, title]) => ({ key, title, lines: texts(notes[key]) })).filter((part) => part.lines.length)
  if (!parts.length) return <p className="text-sm text-muted-foreground">AI found nothing to say about this report.</p>
  return (
    <div className="space-y-4 text-sm">
      {parts.map((part) => (
        <div key={part.key}>
          <h4 className="font-medium text-foreground">{part.title}</h4>
          {part.lines.length === 1 ? <p className="mt-1 text-pretty text-muted-foreground">{part.lines[0]}</p> : (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{part.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
          )}
        </div>
      ))}
    </div>
  )
}

/** One report: what it is, who made it, AI notes, and what the person may do with it. */
export function ReportDrawer({ report, onClose }: { report: Report; onClose: () => void }) {
  const home = useHome()
  const rights = useReportRights()
  const related = useOwnerData<{ data: { id: string; name: string; type: string }[] }>(`/tenant-reports/${report.id}/related`)
  const filters = useOwnerData<{ data: { owners: { id: string; name: string }[] } }>("/tenant-reports/filters")
  const dataset = related.data?.data.find((one) => one.type === "dataset")
  const maker = filters.data?.data.owners.find((one) => one.id === report.created_by_id)?.name
  // AI notes cost AI time, so they are written only when someone asks
  const notes = useMutation({ mutationFn: async () => (await api.get<{ data: Notes }>(`/tenant-reports/${report.id}/insights`)).data.data })

  return (
    <Drawer
      open onClose={onClose} title={report.title} description={kindName(report.category)}
      footer={(rights.download && isMade(report)) || rights.any ? (
        <div className="flex items-center justify-end gap-2">
          <ReportMenu report={report} onGone={onClose} />
          {rights.download && isMade(report) && <DownloadMenu report={report} main />}
        </div>
      ) : undefined}
    >
      <DrawerSection title="About this report">
        <Details
          items={[
            ["State", <ReportState key="state" report={report} />],
            ["Dataset", related.isPending ? "One moment…" : dataset ? <Link key="dataset" href={`${home}/datasets/${dataset.id}`} className="text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400">{dataset.name}</Link> : related.error ? "—" : "Deleted"],
            ["Made by", filters.isPending ? "One moment…" : maker ?? "—"],
            ["Created", dateTime(report.created_at)],
          ]}
        />
      </DrawerSection>
      <DrawerSection title="AI notes">
        {notes.data ? <NotesView notes={notes.data} /> : notes.isPending ? <Loading rows={4} /> : (
          <div className="space-y-3">
            <p className="text-pretty text-sm text-muted-foreground">AI reads the dataset behind this report and writes what stands out. This takes a moment.</p>
            {notes.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{errorText(notes.error)}</p>}
            <QuietButton onClick={() => notes.mutate()}>{notes.isError ? "Try again" : "Write AI notes"}</QuietButton>
          </div>
        )}
      </DrawerSection>
    </Drawer>
  )
}
