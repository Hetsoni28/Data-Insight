"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronDown, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useCan, type Permission } from "../../access"
import { NewReportDialog } from "../../reports/NewReportDialog"
import { PrimaryButton, QuietButton } from "../../ui"
import { AlertsDrawer } from "./AlertsDrawer"
import { excelOf, isBusy, type DatasetDetails } from "./dataset"
import { FilesDrawer } from "./FilesDrawer"
import { ScheduleDrawer } from "./ScheduleDrawer"
import { ShareDrawer } from "./ShareDrawer"

type Open = "files" | "report" | "schedule" | "alerts" | "share" | null

const MORE: { open: Exclude<Open, null>; label: string; help: string; needs: Permission }[] = [
  { open: "schedule", label: "Schedule", help: "A new AI report on a regular day", needs: "REPORT_SCHEDULE" },
  { open: "alerts", label: "Alerts", help: "A notification when a row matches", needs: "DATASET_EXPORT" },
  { open: "share", label: "Share", help: "A link to the quality report", needs: "DATASET_SHARE" },
]

export function DatasetActions({ dataset }: { dataset: DatasetDetails }) {
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)
  const busy = isBusy(dataset.status)
  const wasBusy = useRef(busy)
  const ready = dataset.status === "ready" && !!excelOf(dataset)
  const can = useCan()
  const more = MORE.filter((item) => can(item.needs))

  // Whoever closed the panel hears when the files are there
  useEffect(() => {
    if (wasBusy.current && !busy && ready) toast.success("The Excel and PDF files are ready.")
    wasBusy.current = busy
  }, [busy, ready])

  return (
    <>
      {can("DATASET_DOWNLOAD") && (
        <QuietButton onClick={() => setOpen("files")}>
          {busy && <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden />}
          {!busy ? "Excel and PDF" : dataset.profile ? "Making files…" : "Reading the data…"}
        </QuietButton>
      )}
      {/* One main action, one next to it, the rest in a menu. Each role sees what it may use. */}
      {more.length > 0 && <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <QuietButton>More<ChevronDown aria-hidden /></QuietButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56 rounded-none p-1 shadow-md">
          {more.map((item) => (
            <DropdownMenuItem key={item.open} onClick={() => setOpen(item.open)} className="flex-col items-start gap-0 rounded-none py-2">
              <span className="font-medium text-foreground">{item.label}</span>
              <span className="text-xs text-muted-foreground">{item.help}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>}
      {can("REPORT_CREATE") && <PrimaryButton onClick={() => setOpen("report")}>Create report</PrimaryButton>}

      {open === "files" && <FilesDrawer dataset={dataset} onClose={close} />}
      {open === "report" && <NewReportDialog dataset={dataset} onClose={close} />}
      {open === "schedule" && <ScheduleDrawer dataset={dataset} onClose={close} />}
      {open === "alerts" && <AlertsDrawer dataset={dataset} onClose={close} />}
      {open === "share" && <ShareDrawer dataset={dataset} onClose={close} />}
    </>
  )
}
