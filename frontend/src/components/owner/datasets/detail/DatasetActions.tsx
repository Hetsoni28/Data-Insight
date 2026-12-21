"use client"

import { useEffect, useRef, useState } from "react"
import { LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { NewReportDialog } from "../../reports/NewReportDialog"
import { PrimaryButton, QuietButton } from "../../ui"
import { AlertsDrawer } from "./AlertsDrawer"
import { excelOf, isBusy, type DatasetDetails } from "./dataset"
import { FilesDrawer } from "./FilesDrawer"
import { ScheduleDrawer } from "./ScheduleDrawer"
import { ShareDrawer } from "./ShareDrawer"

type Open = "files" | "report" | "schedule" | "alerts" | "share" | null

export function DatasetActions({ dataset }: { dataset: DatasetDetails }) {
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)
  const busy = isBusy(dataset.status)
  const wasBusy = useRef(busy)
  const ready = dataset.status === "ready" && !!excelOf(dataset)

  // Whoever closed the panel hears when the files are there
  useEffect(() => {
    if (wasBusy.current && !busy && ready) toast.success("The Excel and PDF files are ready.")
    wasBusy.current = busy
  }, [busy, ready])

  return (
    <>
      <QuietButton onClick={() => setOpen("files")}>
        {busy && <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden />}
        {!busy ? "Excel and PDF" : dataset.profile ? "Making files…" : "Reading the data…"}
      </QuietButton>
      <QuietButton onClick={() => setOpen("schedule")}>Schedule</QuietButton>
      <QuietButton onClick={() => setOpen("alerts")}>Alerts</QuietButton>
      <QuietButton onClick={() => setOpen("share")}>Share</QuietButton>
      <PrimaryButton onClick={() => setOpen("report")}>Create report</PrimaryButton>

      {open === "files" && <FilesDrawer dataset={dataset} onClose={close} />}
      {open === "report" && <NewReportDialog dataset={dataset} onClose={close} />}
      {open === "schedule" && <ScheduleDrawer dataset={dataset} onClose={close} />}
      {open === "alerts" && <AlertsDrawer dataset={dataset} onClose={close} />}
      {open === "share" && <ShareDrawer dataset={dataset} onClose={close} />}
    </>
  )
}
