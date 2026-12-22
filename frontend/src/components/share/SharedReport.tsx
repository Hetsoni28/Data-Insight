"use client"

import { useEffect, useState } from "react"
import { Download } from "lucide-react"
import { Logo } from "@/components/atoms/Logo"
import { bytes, date, number } from "@/components/owner/format"
import { Details, Loading, Panel, StatStrip, Status } from "@/components/owner/ui"

/** What the server shows to anyone with the link. */
interface Shared {
  dataset_name: string
  row_count: number | null
  column_count: number | null
  quality_score: number | null
  quality_grade: string | null
  duplicate_rows: number
  sparsity_pct: number
  file_size_bytes: number | null
  has_excel: boolean
  has_clean_export: boolean
  allow_excel_download: boolean
  allow_clean_download: boolean
  expires_at: string | null
  created_at: string
}

type State =
  | { kind: "loading" }
  | { kind: "ready"; data: Shared }
  | { kind: "gone"; status: number; message: string }

const percent = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`

/** The page a shared link opens. Nobody is signed in here. */
export function SharedReport({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: "loading" })

  useEffect(() => {
    let cancelled = false
    fetch(`/api/v1/share-links/${encodeURIComponent(token)}`)
      .then(async (response) => {
        const body = await response.json().catch(() => null)
        if (cancelled) return
        if (response.ok && body?.status === "success") setState({ kind: "ready", data: body.data })
        else setState({ kind: "gone", status: response.status, message: typeof body?.detail === "string" ? body.detail : "" })
      })
      .catch(() => !cancelled && setState({ kind: "gone", status: 0, message: "" }))
    return () => { cancelled = true }
  }, [token])

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50/50 text-foreground dark:bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 w-full max-w-4xl items-center px-4 sm:px-6">
          <Logo size={30} href={null} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        {state.kind === "loading" && <Panel><Loading rows={5} /></Panel>}
        {state.kind === "gone" && <Gone status={state.status} message={state.message} />}
        {state.kind === "ready" && <Report token={token} data={state.data} />}
      </main>
      <footer className="border-t border-border px-4 py-4 text-center text-xs text-muted-foreground">
        Shared with Data Insight
      </footer>
    </div>
  )
}

function Report({ token, data }: { token: string; data: Shared }) {
  const rows = data.row_count ?? 0
  const doubles = data.duplicate_rows ?? 0
  const empty = data.sparsity_pct ?? 0
  const excel = data.allow_excel_download
  const clean = data.allow_clean_download

  return (
    <>
      <title>{`${data.dataset_name} | Data Insight`}</title>
      <div className="space-y-1">
        <h1 className="text-balance text-2xl font-semibold">{data.dataset_name}</h1>
        <p className="text-sm text-muted-foreground">
          Shared on {date(data.created_at)}. {data.expires_at ? `The link works until ${date(data.expires_at)}.` : "The link has no end date."}
        </p>
      </div>

      <StatStrip
        stats={[
          { label: "Rows", value: number(data.row_count) },
          { label: "Columns", value: number(data.column_count) },
          { label: "Size", value: bytes(data.file_size_bytes) },
          {
            label: "Data quality",
            value: data.quality_score == null ? "—" : `${Math.round(data.quality_score)}%`,
            note: data.quality_grade ? `Grade ${data.quality_grade}` : undefined,
          },
        ]}
      />

      <Panel title="Quality" description="Checked over every row of the file.">
        <Details
          items={[
            ["Double rows", doubles
              ? <Status tone="warn">{number(doubles)}{rows ? `, ${percent((doubles / rows) * 100)} of the rows` : ""}</Status>
              : <Status tone="good">None</Status>],
            ["Empty cells", empty
              ? <Status tone={empty > 5 ? "warn" : "neutral"}>{percent(empty)} of all cells</Status>
              : <Status tone="good">None</Status>],
          ]}
        />
      </Panel>

      {(excel || clean) && (
        <Panel title="Files" description="They download straight to your device.">
          <ul className="divide-y divide-border border-y border-border text-sm">
            {excel && <FileRow name="AI Excel workbook" ready={data.has_excel} href={`/api/v1/share-links/${encodeURIComponent(token)}/excel-download`} />}
            {clean && <FileRow name="Cleaned data" ready={data.has_clean_export} href={`/api/v1/share-links/${encodeURIComponent(token)}/clean-download`} />}
          </ul>
        </Panel>
      )}
    </>
  )
}

function FileRow({ name, ready, href }: { name: string; ready: boolean; href: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <span className="font-medium">{name}</span>
      {ready ? (
        // A plain link: the browser saves the file itself, however large it is
        <a
          href={href} download
          className="inline-flex h-9 items-center gap-2 bg-emerald-700 px-3.5 text-sm font-medium text-white outline-none hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500/50"
        >
          <Download className="size-4" aria-hidden />
          Download
        </a>
      ) : <span className="text-muted-foreground">Not made yet</span>}
    </li>
  )
}

function Gone({ status, message }: { status: number; message: string }) {
  const [title, text] =
    status === 410 ? ["This link no longer works", `${message || "It has expired or was turned off."} Ask the person who sent it for a new link.`]
    : status === 404 ? ["This link does not exist", "Check that the whole address was copied, or ask the person who sent it for the link again."]
    : ["The report could not be loaded", "The server did not answer. Check your connection and open the link again."]
  return (
    <Panel>
      <div role="alert" className="mx-auto max-w-md px-4 py-10 text-center">
        <title>{`${title} | Data Insight`}</title>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="mt-1 text-pretty text-sm text-muted-foreground">{text}</p>
      </div>
    </Panel>
  )
}
