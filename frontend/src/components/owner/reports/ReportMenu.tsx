"use client"

import { useState } from "react"
import { ChevronDown, Ellipsis } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useAuth } from "@/hooks/useAuth"
import api from "@/lib/api"
import { downloadBlob } from "@/lib/download"
import { ReportService } from "@/lib/report.service"
import { useCan } from "../access"
import { useOwnerAction } from "../data"
import { FormDialog, PrimaryButton, QuietButton, Status } from "../ui"

export interface Report { id: string; title: string; status: string; category: string; created_at: string; dataset_id?: string | null; created_by_id?: string | null }

export const isBusy = (report: Report) => ["queued", "generating"].includes(report.status)
/** Ready to download or export: made, and not failed */
export const isMade = (report: Report) => !isBusy(report) && report.status !== "error"

export function ReportState({ report }: { report: Report }) {
  if (isBusy(report)) return <Status tone="neutral">Being made</Status>
  if (report.status === "error") return <Status tone="bad">Failed</Status>
  if (report.status === "rejected") return <Status tone="bad">Rejected</Status>
  if (report.status === "archived") return <Status tone="neutral">Archived</Status>
  return <Status tone="good">{report.status === "approved" ? "Approved" : "Ready"}</Status>
}

const fileName = (report: Report) => report.title.replace(/[^\p{L}\p{N}_-]+/gu, "_")

/** What the person may do with reports. The server checks the same rules. */
export function useReportRights() {
  const can = useCan()
  const me = useAuth().data?.id
  return {
    download: can("REPORT_EXPORT"),
    copy: can("REPORT_CREATE"),
    // Some roles may archive and delete only the reports they made themselves
    change: (report: Report) => can("REPORT_DELETE") || (can("REPORT_DELETE_OWN") && !!me && report.created_by_id === me),
    any: can("REPORT_EXPORT") || can("REPORT_CREATE") || can("REPORT_DELETE") || can("REPORT_DELETE_OWN"),
  }
}

/** Every file a report can be downloaded as. The Excel workbook is the report itself. */
const FILES = [
  { format: "xlsx", label: "Excel workbook", help: "The report with all its sheets" },
  { format: "pdf", label: "PDF", help: "To read or print" },
  { format: "csv", label: "CSV", help: "The numbers, for other tools" },
  { format: "json", label: "JSON", help: "The numbers, for developers" },
]

/** One button that downloads a report in the format the person picks. */
export function DownloadMenu({ report, main }: { report: Report; main?: boolean }) {
  const download = useOwnerAction(
    async (format: string) => {
      const file = format === "xlsx"
        ? await api.get(`/tenant-reports/${report.id}/download`, { responseType: "blob" })
        : await api.post(`/tenant-reports/${report.id}/export`, { format_type: format }, { responseType: "blob" })
      downloadBlob(file.data, `${fileName(report)}.${format}`)
    },
    { done: "The file is downloaded." },
  )
  const Button = main ? PrimaryButton : QuietButton
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size={main ? undefined : "sm"} disabled={download.isPending} aria-label={`Download ${report.title}`}>
          {download.isPending ? "One moment…" : "Download"}<ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-none p-1 shadow-md">
        {FILES.map((file) => (
          <DropdownMenuItem key={file.format} onClick={() => download.mutate(file.format)} className="flex-col items-start gap-0 rounded-none py-2">
            <span className="font-medium text-foreground">{file.label}</span>
            <span className="text-xs text-muted-foreground">{file.help}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Copy, archive and delete for one report. The same menu is in the table and in the details. */
export function ReportMenu({ report, onGone }: { report: Report; onGone?: () => void }) {
  const rights = useReportRights()
  const [deleting, setDeleting] = useState(false)
  const act = useOwnerAction((action: "duplicate" | "archive") => api.post(`/tenant-reports/${report.id}/action/${action}`), {
    done: (_result, action) => (action === "duplicate" ? `A copy of ${report.title} is made.` : `${report.title} is archived.`),
  })
  const remove = useOwnerAction(() => ReportService.delete(report.id), {
    done: `${report.title} is deleted.`, onDone: () => { setDeleting(false); onGone?.() },
  })

  const made = isMade(report)
  const mayChange = rights.change(report)
  const items = [
    ...(rights.copy && made ? [{ key: "copy", label: "Make a copy", run: () => act.mutate("duplicate") }] : []),
    ...(mayChange && report.status !== "archived" ? [{ key: "archive", label: "Archive", run: () => act.mutate("archive") }] : []),
  ]
  if (!items.length && !mayChange) return null
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <QuietButton size="sm" aria-label={`More for ${report.title}`} disabled={act.isPending}><Ellipsis aria-hidden /></QuietButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 rounded-none p-1 shadow-md">
          {items.map((item) => <DropdownMenuItem key={item.key} onClick={item.run} className="rounded-none py-2">{item.label}</DropdownMenuItem>)}
          {mayChange && (
            <>
              {items.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={() => setDeleting(true)} className="rounded-none py-2 text-red-700 dark:text-red-400">Delete</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {deleting && (
        <FormDialog
          open onClose={() => setDeleting(false)} danger busy={remove.isPending} onSubmit={() => remove.mutate()}
          title={`Delete ${report.title}?`} submit="Delete report" description="Everybody in your organization loses this report."
        />
      )}
    </>
  )
}
