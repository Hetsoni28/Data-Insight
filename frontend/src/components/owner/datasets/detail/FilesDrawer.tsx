"use client"

import { useEffect, useState } from "react"
import { FileSpreadsheet, FileText, LoaderCircle } from "lucide-react"
import api, { API_BASE_URL } from "@/lib/api"
import { useCan, useHome } from "../../access"
import { useOwnerAction, useOwnerData } from "../../data"
import { ago, bytes } from "../../format"
import { Drawer, Notice, PrimaryButton, Problem, QuietButton } from "../../ui"
import { isBusy, type DatasetDetails } from "./dataset"

/** The server takes a job as lost after this time, see AI_FILES_LOST_AFTER in tenant_datasets.py */
const LOST_AFTER = 20 * 60_000

const FILES = {
  excel: { name: "Excel workbook", Icon: FileSpreadsheet },
  pdf: { name: "PDF report", Icon: FileText },
}
type Kind = keyof typeof FILES
interface MadeFile { id: Kind; size_bytes: number | null; made_at: string | null }

/** Both files keep this row in every state, so nothing jumps when they are ready. */
function FileRow({ kind, facts, children }: { kind: Kind; facts: React.ReactNode; children?: React.ReactNode }) {
  const { name, Icon } = FILES[kind]
  return (
    <li className="grid min-h-18 grid-cols-[1.5rem_1fr] items-center gap-x-3 gap-y-3 px-4 py-3 sm:grid-cols-[1.5rem_1fr_auto]">
      <Icon className="size-6 text-emerald-700 dark:text-emerald-400" aria-hidden />
      <div className="min-w-0 text-sm">
        <p className="font-medium text-foreground">{name}</p>
        <p className="tabular-nums text-muted-foreground">{facts}</p>
      </div>
      {children && <div className="col-start-2 flex items-center gap-2 sm:col-start-3 sm:justify-end">{children}</div>}
    </li>
  )
}

function FileButtons({ kind, dataset }: { kind: Kind; dataset: DatasetDetails }) {
  const { name } = FILES[kind]
  /** The browser fetches the file itself, so a large one needs no memory here and shows its progress. */
  const link = async (view: boolean) =>
    new URL((await api.get<{ url: string }>(`/tenant-datasets/${dataset.id}/files/${kind}/link`, { params: { view } })).data.url, API_BASE_URL).href
  const download = useOwnerAction(async () => window.location.assign(await link(false)), { done: `The ${name} is being downloaded.` })
  const open = useOwnerAction(async (tab: Window | null) => {
    try {
      const url = await link(true)
      if (tab) tab.location.href = url
    } catch (error) {
      tab?.close()
      throw error
    }
  }, { done: "The PDF is open in a new tab." })
  const busy = download.isPending || open.isPending
  return (
    <>
      {/* The tab has to open during the click, or the browser blocks it */}
      {kind === "pdf" && <QuietButton disabled={busy} onClick={() => open.mutate(window.open("", "_blank"))}>Open</QuietButton>}
      <PrimaryButton className="w-28" disabled={busy} aria-label={`Download ${name}`} onClick={() => download.mutate()}>
        {download.isPending ? "One moment…" : "Download"}
      </PrimaryButton>
    </>
  )
}

/** The files are made by a background job. Without a worker they would never come, so that is said here. */
function MakingNote({ since, onAgain }: { since: string; onAgain?: () => void }) {
  // Only the owner can see the state of the server
  const owner = useHome().startsWith("/owner")
  const health = useOwnerData<{ data: { id: string; status: string }[] }>("/owner/health", undefined, { every: 15_000, enabled: owner })
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])
  if (health.data?.data.find((part) => part.id === "jobs")?.status === "down") {
    return <Notice>The background worker is not running. The files are made as soon as someone starts it on the server.</Notice>
  }
  if (onAgain && now - new Date(since).getTime() > LOST_AFTER) {
    return <Action text="This takes longer than usual."><QuietButton onClick={onAgain}>Try again</QuietButton></Action>
  }
  return <p className="text-sm text-muted-foreground">This takes a few minutes. You can close this panel, the files appear here when they are ready.</p>
}

function Action({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <p className="text-sm text-muted-foreground">{text}</p>
      {children}
    </div>
  )
}

export function FilesDrawer({ dataset, onClose }: { dataset: DatasetDetails; onClose: () => void }) {
  const busy = isBusy(dataset.status)
  const mayMake = useCan()("DATASET_AI_EXCEL")
  // The time is part of the request, so new files are not shown with the facts of the old ones
  const files = useOwnerData<{ data: MadeFile[] }>(`/tenant-datasets/${dataset.id}/files`, { changed: dataset.updated_at }, { enabled: !busy })
  const make = useOwnerAction(() => api.post(`/tenant-datasets/${dataset.id}/ai-excel`), { done: "The files are being made." })
  const made = (kind: Kind) => (busy ? undefined : files.data?.data.find((file) => file.id === kind))
  const any = !!(made("excel") || made("pdf"))
  const waiting = make.isPending || (!busy && files.isPending)

  const facts = (kind: Kind) => {
    if (busy) return <span className="inline-flex items-center gap-2"><LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />Being made</span>
    const file = made(kind)
    if (file) return [file.size_bytes && bytes(file.size_bytes), file.made_at && `made ${ago(file.made_at).toLowerCase()}`].filter(Boolean).join(", ")
    return files.isPending ? "One moment…" : "Not made yet"
  }

  return (
    <Drawer open onClose={onClose} title="Excel and PDF" description="AI reads the data and writes both files.">
      {!busy && dataset.status === "error" && <Notice>The files could not be made the last time. {dataset.error_message}</Notice>}
      {files.error && !busy ? <Problem error={files.error} onRetry={files.refetch} /> : (
        <div className="space-y-4" aria-live="polite">
          <ul className="divide-y divide-border border border-border">
            {(["excel", "pdf"] as const).map((kind) => (
              <FileRow key={kind} kind={kind} facts={facts(kind)}>
                {made(kind) && <FileButtons kind={kind} dataset={dataset} />}
              </FileRow>
            ))}
          </ul>
          {busy ? <MakingNote since={dataset.updated_at} onAgain={mayMake ? () => make.mutate() : undefined} /> : !mayMake ? (
            !any && <p className="text-sm text-muted-foreground">Your role can download the files. Someone who can make them has to start it first.</p>
          ) : any ? (
            <Action text="New files replace these."><QuietButton disabled={waiting} onClick={() => make.mutate()}>{make.isPending ? "One moment…" : "Make again"}</QuietButton></Action>
          ) : (
            <Action text="This takes a few minutes."><PrimaryButton disabled={waiting} onClick={() => make.mutate()}>{make.isPending ? "One moment…" : "Make the files"}</PrimaryButton></Action>
          )}
        </div>
      )}
    </Drawer>
  )
}
