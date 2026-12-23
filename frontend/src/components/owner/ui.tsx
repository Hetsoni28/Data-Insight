"use client"

import { useId, useState } from "react"
import Link from "next/link"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import { Download, RefreshCw, Search, X } from "lucide-react"
import { toast } from "sonner"
import { Button, type ButtonProps } from "@/components/ui/button"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent } from "@/components/ui/sheet"
import { exportToCsv } from "@/lib/exportToCsv"
import { cn } from "@/lib/utils"
import { errorText } from "./data"

/* ── Page ─────────────────────────────────────────────────────────────────── */

export function OwnerPage({ title, description, actions, children }: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <title>{`${title} | Data Insight`}</title>
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 space-y-1">
          <h1 className="text-balance text-xl font-semibold text-foreground">{title}</h1>
          {description && <p className="max-w-2xl text-pretty text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  )
}

/** On phones buttons and fields are 44px tall, the size a thumb hits reliably. */
const TAP = "max-sm:h-11"

export function PrimaryButton({ className, ...props }: ButtonProps) {
  return (
    <Button
      size="lg"
      className={cn("bg-emerald-700 px-3.5 text-white hover:bg-emerald-800 dark:bg-emerald-700 dark:hover:bg-emerald-800", props.size !== "sm" && TAP, className)}
      {...props}
    />
  )
}

export function QuietButton({ className, ...props }: ButtonProps) {
  return <Button variant="outline" size="lg" className={cn("px-3", props.size !== "sm" && TAP, className)} {...props} />
}

export function DangerButton({ className, ...props }: ButtonProps) {
  return <Button size="lg" className={cn("bg-red-700 px-3.5 text-white hover:bg-red-800", props.size !== "sm" && TAP, className)} {...props} />
}

/** The main action of a page when it is a page of its own. */
export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <PrimaryButton asChild><Link href={href}>{children}</Link></PrimaryButton>
}

/** Leads from one page to another. */
export function PageLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="-my-2 inline-block py-2 text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">{children}</Link>
}

/** Loads every number on the page again. */
export function RefreshButton() {
  const queryClient = useQueryClient()
  const busy = useIsFetching({ queryKey: ["owner"] }) > 0
  return (
    <QuietButton onClick={() => queryClient.invalidateQueries({ queryKey: ["owner"] })} disabled={busy}>
      <RefreshCw className={cn(busy && "animate-spin motion-reduce:animate-none")} aria-hidden />
      Refresh
    </QuietButton>
  )
}

/** Saves a list as CSV. `load` may fetch more than what is on the screen. */
export function ExportButton({ filename, load }: { filename: string; load: () => Promise<Record<string, unknown>[]> }) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const rows = await load()
      const saved = exportToCsv(`${filename}-${new Date().toISOString().slice(0, 10)}.csv`, rows)
      if (!saved) toast.info("There is nothing to export.")
    } catch (error) {
      toast.error(errorText(error, "The export did not work. Please try again."))
    } finally {
      setBusy(false)
    }
  }
  return (
    <QuietButton onClick={run} disabled={busy}>
      <Download aria-hidden />
      {busy ? "Exporting…" : "Export CSV"}
    </QuietButton>
  )
}

/* ── Numbers ──────────────────────────────────────────────────────────────── */

export interface Stat {
  label: string
  value: React.ReactNode
  note?: React.ReactNode
  tone?: "bad" | "warn"
  /** Opens the page behind the number; the whole box is the link */
  href?: string
}

const COLUMNS: Record<number, string> = {
  2: "grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
  5: "grid-cols-2 lg:grid-cols-5",
  6: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6",
}

/** The page's main numbers in one row. The lines between them are the gaps of the grid. */
export function StatStrip({ stats, loading, error, onRetry }: {
  stats: Stat[]
  loading?: boolean
  error?: unknown
  onRetry?: () => void
}) {
  if (error) return <Panel><Problem error={error} onRetry={onRetry} /></Panel>
  return (
    <dl className={cn("grid gap-px overflow-hidden border border-border bg-border", COLUMNS[stats.length])}>
      {stats.map((stat, index) => (
        <div
          key={stat.label}
          className={cn(
            "bg-card px-4 py-3.5", stats.length === 5 && index === 0 && "max-lg:col-span-2",
            stat.href && "relative hover:bg-muted/40 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-emerald-700 dark:has-[a:focus-visible]:outline-emerald-400",
          )}
        >
          <dt className="text-sm text-muted-foreground">
            {stat.href ? <Link href={stat.href} data-own-focus className="outline-none after:absolute after:inset-0">{stat.label}</Link> : stat.label}
          </dt>
          <dd className="mt-1">
            {loading ? (
              <span className="block h-7 w-20 animate-pulse bg-muted motion-reduce:animate-none" />
            ) : (
              <span className={cn("text-xl font-semibold tabular-nums", stat.tone === "bad" && "text-red-700 dark:text-red-400", stat.tone === "warn" && "text-amber-700 dark:text-amber-400")}>
                {stat.value}
              </span>
            )}
            {stat.note && !loading && <span className="mt-0.5 block text-xs text-muted-foreground">{stat.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function Panel({ title, description, actions, children, className, flush }: {
  title?: string
  description?: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  /** For tables and lists that reach the edges */
  flush?: boolean
}) {
  return (
    <section className={cn("min-w-0 border border-border bg-card", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-3">
          <div className="min-w-0">
            {title && <h2 className="text-balance text-base font-semibold text-foreground">{title}</h2>}
            {description && <p className="mt-0.5 text-pretty text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={flush ? "border-t border-border" : cn("px-4 pb-4", !title && !actions && "pt-4")}>{children}</div>
    </section>
  )
}

export type Tone = "good" | "warn" | "bad" | "neutral"

const DOTS: Record<Tone, string> = {
  good: "bg-emerald-600 dark:bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-red-600 dark:bg-red-500",
  neutral: "bg-slate-400 dark:bg-slate-500",
}

/** A state in words. The colored mark only repeats what the words say. */
export function Status({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className={cn("size-2 shrink-0 rounded-full", DOTS[tone])} aria-hidden />
      {children}
    </span>
  )
}

/** How much of a limit is used. */
export function Meter({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(percent))}
      className="h-1.5 w-full bg-muted"
    >
      <div
        className={cn("h-full", percent >= 100 ? "bg-red-600" : percent >= 80 ? "bg-amber-500" : "bg-emerald-600")}
        style={{ width: `${Math.min(100, percent)}%` }}
      />
    </div>
  )
}

/** Label and value pairs, for details. */
export function Details({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="divide-y divide-border text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 py-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="wrap-break-word text-foreground tabular-nums">{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  )
}

/* ── States ───────────────────────────────────────────────────────────────── */

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-4 py-10 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      {children && <p className="mt-1 text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

export function Problem({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-md px-4 py-10 text-center">
      <p className="text-sm font-medium text-foreground">This could not be loaded</p>
      <p className="mt-1 text-sm text-muted-foreground">{errorText(error, "The server did not answer. Check your connection and try again.")}</p>
      {onRetry && <QuietButton className="mt-4" onClick={onRetry}>Try again</QuietButton>}
    </div>
  )
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" className="space-y-3 py-2">
      <span className="sr-only">Loading</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-5 animate-pulse bg-muted motion-reduce:animate-none" style={{ width: `${92 - (i % 3) * 14}%` }} />
      ))}
    </div>
  )
}

/** Something the owner should know about the whole page. */
export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
      {children}
    </p>
  )
}

/* ── Controls ─────────────────────────────────────────────────────────────── */

export function TabBar<T extends string>({ tabs, value, onChange, label }: {
  tabs: { value: T; label: string; count?: number }[]
  value: T
  onChange: (tab: T) => void
  label: string
}) {
  const move = (event: React.KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (!step) return
    const next = tabs[(index + step + tabs.length) % tabs.length]
    onChange(next.value)
    document.getElementById(`tab-${next.value}`)?.focus()
  }
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar flex gap-6 overflow-x-auto overflow-y-hidden border-b border-border">
      {tabs.map((tab, index) => (
        <button
          key={tab.value} id={`tab-${tab.value}`} type="button" role="tab"
          aria-selected={tab.value === value} tabIndex={tab.value === value ? 0 : -1}
          onClick={() => onChange(tab.value)} onKeyDown={(event) => move(event, index)}
          className={cn(
            "-mb-px shrink-0 border-b-2 pb-2.5 pt-1 text-sm font-medium outline-none transition-colors focus-visible:bg-muted",
            tab.value === value
              ? "border-emerald-700 text-foreground dark:border-emerald-500"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
          {!!tab.count && <span className="ml-1.5 text-muted-foreground tabular-nums">{tab.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        type="text" role="searchbox" value={value} placeholder={placeholder} aria-label={placeholder}
        onChange={(event) => onChange(event.target.value)} className="h-9 bg-card px-8 max-sm:h-11"
      />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
          <X className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  )
}

const SELECT = "h-9 max-sm:h-11 border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-[#121212]"

export interface Option { value: string; label: string }

/** A native select: works with the keyboard and on phones without extra code. */
export function FilterSelect({ label, value, onChange, options, all }: {
  label: string
  value: string
  onChange: (value: string) => void
  options: Option[]
  /** Text of the choice that filters nothing */
  all?: string
}) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className={SELECT}>
      {all && <option value="">{all}</option>}
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  )
}

export const PERIODS: Option[] = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
]

/** A labelled form field. `render` gets the id that ties the label to the control. */
export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: (id: string) => React.ReactNode }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">{label}</label>
      {children(id)}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function TextInput({ className, ...props }: React.ComponentProps<"input">) {
  return <Input className={cn("h-9 max-sm:h-11", className)} {...props} />
}

export function TextArea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      rows={4}
      className={cn("w-full border border-input bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50", className)}
      {...props}
    />
  )
}

export function SelectInput({ options, className, ...props }: React.ComponentProps<"select"> & { options: Option[] }) {
  return (
    <select className={cn(SELECT, "w-full", className)} {...props}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  )
}

/* ── Overlays ─────────────────────────────────────────────────────────────── */

/** Details of one row, next to the list they belong to. */
export function Drawer({ open, onClose, title, description, children, footer }: {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  const id = useId()
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        role="dialog" aria-modal="true" aria-labelledby={id}
        className="w-full gap-0 bg-card p-0 sm:max-w-lg dark:bg-[#121212]"
      >
        <div className="border-b border-border px-5 py-4 pr-14">
          <h2 id={id} className="wrap-break-word text-lg font-semibold text-foreground">{title}</h2>
          {description && <div className="mt-0.5 text-sm text-muted-foreground">{description}</div>}
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="flex flex-wrap gap-2 border-t border-border px-5 py-4">{footer}</div>}
      </SheetContent>
    </Sheet>
  )
}

export function DrawerSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  )
}

/** A form, or a question, in the middle of the screen. */
export function FormDialog({ open, onClose, title, description, children, submit, busy, disabled, danger, onSubmit, wide }: {
  open: boolean
  onClose: () => void
  title: string
  description?: React.ReactNode
  children?: React.ReactNode
  /** Names the action, for example "Suspend organization" */
  submit: string
  busy?: boolean
  disabled?: boolean
  danger?: boolean
  wide?: boolean
  onSubmit: () => void
}) {
  const id = useId()
  const Submit = danger ? DangerButton : PrimaryButton
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent aria-labelledby={id} className={cn("max-h-[90dvh] overflow-y-auto bg-card dark:bg-[#121212]", wide && "sm:max-w-2xl")}>
        <form onSubmit={(event) => { event.preventDefault(); if (!busy && !disabled) onSubmit() }} className="space-y-4">
          <div className="pr-8">
            <h2 id={id} className="text-lg font-semibold text-foreground">{title}</h2>
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          </div>
          {children}
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <QuietButton type="button" onClick={onClose} disabled={busy}>Cancel</QuietButton>
            <Submit type="submit" disabled={busy || disabled}>{busy ? "One moment…" : submit}</Submit>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
