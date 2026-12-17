import type { CSSProperties, ReactNode } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * Loading screens shaped like the real pages, so nothing jumps when the data arrives.
 * One `PageSkeleton` with a layout per kind of page, plus the small pieces
 * (table rows, list rows, card grid) for loading states inside a page.
 */

export type SkeletonVariant =
  | "dashboard" | "table" | "grid" | "analytics" | "list" | "settings"
  | "profile" | "chat" | "builder" | "detail" | "upload" | "board" | "form"

/** Delay for each block, so the page fills in from top to bottom. */
const rise = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 12) * 55}ms` })

const CARD = "rounded-2xl border border-slate-200/80 bg-white dark:border-white/[0.06] dark:bg-white/[0.02]"

// Fixed shapes (not random), so the placeholders look the same on every load
const BARS = [38, 52, 44, 63, 58, 71, 49, 66, 78, 61, 84, 74]
const WIDTHS = [78, 62, 70, 54, 66, 58, 74, 50]
const w = (i: number, scale = 1) => ({ width: `${Math.round(WIDTHS[i % WIDTHS.length] * scale)}%` })

/* ─────────────────────────────── Small pieces ─────────────────────────────── */

function Block({ i = 0, className, children }: { i?: number; className?: string; children: ReactNode }) {
  return <div className={cn(CARD, "skeleton-rise", className)} style={rise(i)}>{children}</div>
}

function PageHeader({ i = 0, actions = 2 }: { i?: number; actions?: number }) {
  return (
    <div className="skeleton-rise flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between" style={rise(i)}>
      <div className="space-y-3">
        <Skeleton className="h-7 w-56 max-w-full rounded-lg" />
        <Skeleton className="h-3.5 w-80 max-w-full" />
      </div>
      {actions > 0 && (
        <div className="flex gap-2">
          {Array.from({ length: actions }, (_, k) => (
            <Skeleton key={k} className={cn("h-10 rounded-lg", k === actions - 1 ? "w-32" : "w-24")} />
          ))}
        </div>
      )}
    </div>
  )
}

function StatCards({ i = 1, count = 4 }: { i?: number; count?: number }) {
  return (
    <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", count >= 4 ? "xl:grid-cols-4" : "xl:grid-cols-3")}>
      {Array.from({ length: count }, (_, k) => (
        <Block key={k} i={i + k} className="p-5">
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-8 rounded-lg" />
          </div>
          <Skeleton className="mt-4 h-7 w-28 rounded-lg" />
          <Skeleton className="mt-3 h-3 w-20" />
        </Block>
      ))}
    </div>
  )
}

function CardTitle({ right = true }: { right?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-2.5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-56 max-w-full" />
      </div>
      {right && <Skeleton className="h-8 w-28 shrink-0 rounded-lg" />}
    </div>
  )
}

function BarChart({ height = "h-64" }: { height?: string }) {
  return (
    <>
      <div className={cn("mt-8 flex items-end gap-2 sm:gap-3", height)}>
        {BARS.map((h, k) => (
          <Skeleton key={k} className="flex-1 rounded-b-none rounded-t-md" style={{ height: `${h}%` }} />
        ))}
      </div>
      <div className="mt-3 flex justify-between">
        {[0, 1, 2, 3, 4, 5].map((k) => <Skeleton key={k} className="h-2.5 w-8" />)}
      </div>
    </>
  )
}

function Donut() {
  return (
    <div className="mt-8 flex flex-col items-center gap-6">
      <Skeleton className="grid h-44 w-44 place-items-center rounded-full">
        <div className="relative z-10 h-[120px] w-[120px] rounded-full bg-white dark:bg-[#0b0b0c]" />
      </Skeleton>
      <div className="w-full space-y-3">
        {[0, 1, 2].map((k) => (
          <div key={k} className="flex items-center gap-3">
            <Skeleton className="h-2.5 w-2.5 rounded-full" />
            <Skeleton className="h-3" style={w(k, 0.6)} />
            <Skeleton className="ml-auto h-3 w-10" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Rows that go inside an existing table's <tbody> while it loads. */
export function SkeletonTableRows({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden className="skeleton-rise" style={rise(r)}>
          {Array.from({ length: cols }, (_, c) => (
            <td key={c} className="px-4 py-4">
              {c === 0 ? (
                <div className="flex items-center gap-3">
                  <Skeleton className="h-8 w-8 shrink-0 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3" style={w(r)} />
                    <Skeleton className="h-2.5 w-1/2" />
                  </div>
                </div>
              ) : c === cols - 1 ? (
                <Skeleton className="ml-auto h-7 w-16 rounded-md" />
              ) : (
                <Skeleton className="h-3" style={w(r + c, 0.8)} />
              )}
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}

/** A table card: toolbar, header row and body rows. */
export function SkeletonTable({ rows = 8, cols = 5, i = 0, toolbar = true }: { rows?: number; cols?: number; i?: number; toolbar?: boolean }) {
  return (
    <Block i={i} className="overflow-hidden">
      {toolbar && (
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4 dark:border-white/[0.06]">
          <Skeleton className="h-9 w-64 max-w-full rounded-lg" />
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="ml-auto h-9 w-24 rounded-lg" />
        </div>
      )}
      <div className="flex gap-6 border-b border-slate-100 bg-slate-50/60 px-4 py-3 dark:border-white/[0.06] dark:bg-white/[0.015]">
        {Array.from({ length: cols }, (_, c) => (
          <Skeleton key={c} className={cn("h-2.5", c === 0 ? "w-32" : "w-16", c === cols - 1 && "ml-auto")} />
        ))}
      </div>
      <table className="w-full">
        <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
          <SkeletonTableRows rows={rows} cols={cols} />
        </tbody>
      </table>
      <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 dark:border-white/[0.06]">
        <Skeleton className="h-3 w-32" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-8 rounded-md" />
          <Skeleton className="h-8 w-8 rounded-md" />
        </div>
      </div>
    </Block>
  )
}

/** List rows (icon, two lines, a badge on the right) for feeds and lists. */
export function SkeletonList({ rows = 6, avatar = "rounded-full", className }: { rows?: number; avatar?: string; className?: string }) {
  return (
    <div aria-hidden className={cn("space-y-5", className)}>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="skeleton-rise flex items-center gap-3" style={rise(r)}>
          <Skeleton className={cn("h-9 w-9 shrink-0", avatar)} />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3" style={w(r)} />
            <Skeleton className="h-2.5 w-1/3" />
          </div>
          <Skeleton className="h-6 w-14 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  )
}

/** A grid of cards with a preview area, for charts, dashboards and integrations. */
export function SkeletonCardGrid({ count = 6, i = 0, className }: { count?: number; i?: number; className?: string }) {
  return (
    <div aria-hidden className={cn("grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3", className)}>
      {Array.from({ length: count }, (_, k) => (
        <Block key={k} i={i + k} className="overflow-hidden">
          <div className="flex h-36 items-end gap-1.5 border-b border-slate-100 bg-slate-50/60 px-5 pb-0 pt-6 dark:border-white/[0.06] dark:bg-white/[0.015]">
            {BARS.slice(k % 4, (k % 4) + 8).map((h, b) => (
              <Skeleton key={b} className="flex-1 rounded-b-none rounded-t" style={{ height: `${h}%` }} />
            ))}
          </div>
          <div className="space-y-3 p-5">
            <div className="flex items-center gap-3">
              <Skeleton className="h-8 w-8 rounded-lg" />
              <Skeleton className="h-3.5" style={w(k, 0.7)} />
            </div>
            <Skeleton className="h-3 w-full" />
            <div className="flex items-center justify-between pt-1">
              <Skeleton className="h-2.5 w-24" />
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
          </div>
        </Block>
      ))}
    </div>
  )
}

/** Labels and inputs, for settings and other forms. */
function FormFields({ fields = 4, columns = 2 }: { fields?: number; columns?: number }) {
  return (
    <div className={cn("mt-6 grid gap-5", columns === 2 && "md:grid-cols-2")}>
      {Array.from({ length: fields }, (_, f) => (
        <div key={f} className="space-y-2">
          <Skeleton className="h-3" style={{ width: `${30 + (f % 3) * 8}%` }} />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      ))}
    </div>
  )
}

function Tabs({ count = 4, i = 0 }: { count?: number; i?: number }) {
  return (
    <div className="skeleton-rise flex gap-2 border-b border-slate-200/80 pb-3 dark:border-white/[0.06]" style={rise(i)}>
      {Array.from({ length: count }, (_, k) => (
        <Skeleton key={k} className={cn("h-8 rounded-lg", k === 0 ? "w-24" : "w-20")} />
      ))}
    </div>
  )
}

/* ─────────────────────────────── Page layouts ─────────────────────────────── */

const LAYOUTS: Record<SkeletonVariant, () => ReactNode> = {
  dashboard: () => (
    <>
      <Block i={0} className="flex flex-col gap-6 p-6 md:flex-row md:items-center md:justify-between md:p-8">
        <div className="space-y-3">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-8 w-72 max-w-full rounded-lg" />
          <Skeleton className="h-3.5 w-96 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-10 w-32 rounded-lg" />
          <Skeleton className="h-10 w-28 rounded-lg" />
        </div>
      </Block>
      <StatCards i={1} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Block i={5} className="p-6 xl:col-span-2"><CardTitle /><BarChart /></Block>
        <Block i={6} className="p-6">
          <Skeleton className="h-4 w-32" />
          <SkeletonList rows={6} className="mt-6" />
        </Block>
      </div>
    </>
  ),

  table: () => (
    <>
      <PageHeader />
      <StatCards i={1} />
      <SkeletonTable i={5} />
    </>
  ),

  grid: () => (
    <>
      <PageHeader />
      <div className="skeleton-rise flex flex-wrap gap-2" style={rise(1)}>
        <Skeleton className="h-9 w-72 max-w-full rounded-lg" />
        {[0, 1, 2].map((k) => <Skeleton key={k} className="h-9 w-20 rounded-full" />)}
      </div>
      <SkeletonCardGrid i={2} />
    </>
  ),

  analytics: () => (
    <>
      <PageHeader actions={1} />
      <StatCards i={1} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Block i={5} className="p-6 xl:col-span-2"><CardTitle /><BarChart /></Block>
        <Block i={6} className="p-6"><CardTitle right={false} /><Donut /></Block>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Block i={7} className="p-6"><CardTitle /><BarChart height="h-44" /></Block>
        <Block i={8} className="p-6">
          <Skeleton className="h-4 w-36" />
          <SkeletonList rows={5} avatar="rounded-lg" className="mt-6" />
        </Block>
      </div>
    </>
  ),

  list: () => (
    <>
      <PageHeader />
      <Tabs i={1} />
      <Block i={2} className="p-6"><SkeletonList rows={8} avatar="rounded-lg" /></Block>
    </>
  ),

  settings: () => (
    <>
      <PageHeader actions={1} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_1fr]">
        <Block i={1} className="hidden h-fit space-y-2 p-3 lg:block">
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <div key={k} className="flex items-center gap-3 rounded-lg px-2 py-2">
              <Skeleton className="h-4 w-4 rounded" />
              <Skeleton className="h-3" style={w(k, 0.8)} />
            </div>
          ))}
        </Block>
        <div className="space-y-6">
          {[0, 1].map((s) => (
            <Block key={s} i={2 + s} className="p-6">
              <CardTitle right={false} />
              <FormFields fields={s === 0 ? 4 : 2} />
              {s === 1 && <Skeleton className="mt-6 h-10 w-32 rounded-lg" />}
            </Block>
          ))}
        </div>
      </div>
    </>
  ),

  profile: () => (
    <>
      <Block i={0} className="overflow-hidden">
        <Skeleton className="h-28 w-full rounded-none" />
        <div className="flex flex-col gap-4 px-6 pb-6 sm:flex-row sm:items-end">
          <div className="-mt-10 h-24 w-24 shrink-0 rounded-2xl bg-white p-1.5 dark:bg-[#0b0b0c]">
            <Skeleton className="h-full w-full rounded-xl" />
          </div>
          <div className="flex-1 space-y-2.5 pb-1">
            <Skeleton className="h-6 w-48 rounded-lg" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="h-10 w-32 rounded-lg" />
        </div>
      </Block>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((k) => (
          <Block key={k} i={1 + k} className="p-4">
            <Skeleton className="h-2.5 w-16" />
            <Skeleton className="mt-3 h-5 w-20 rounded-md" />
          </Block>
        ))}
      </div>
      <Tabs i={5} />
      <Block i={6} className="p-6"><CardTitle right={false} /><FormFields fields={6} /></Block>
    </>
  ),

  chat: () => (
    <div className="grid h-[calc(100dvh-10rem)] min-h-[480px] grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
      <Block i={0} className="hidden flex-col gap-3 p-4 lg:flex">
        <Skeleton className="h-10 w-full rounded-lg" />
        <div className="mt-2 space-y-3">
          {[0, 1, 2, 3, 4, 5, 6].map((k) => <Skeleton key={k} className="h-3" style={w(k)} />)}
        </div>
      </Block>
      <Block i={1} className="flex flex-col p-5">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-4 dark:border-white/[0.06]">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="ml-auto h-8 w-36 rounded-lg" />
        </div>
        <div className="flex-1 space-y-6 py-6">
          {[0, 1, 2, 3].map((k) => {
            const mine = k % 2 === 1
            return (
              <div key={k} className={cn("skeleton-rise flex gap-3", mine && "flex-row-reverse")} style={rise(2 + k)}>
                {!mine && <Skeleton className="h-8 w-8 shrink-0 rounded-full" />}
                <div className={cn("space-y-2 rounded-2xl p-4", mine ? "w-2/5 bg-slate-50 dark:bg-white/[0.03]" : "w-3/5")}>
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3" style={w(k)} />
                  {!mine && <Skeleton className="h-3 w-1/2" />}
                </div>
              </div>
            )
          })}
        </div>
        <Skeleton className="h-14 w-full rounded-2xl" />
      </Block>
    </div>
  ),

  builder: () => (
    <>
      <Block i={0} className="flex items-center gap-3 p-3">
        <Skeleton className="h-9 w-48 rounded-lg" />
        <Skeleton className="ml-auto h-9 w-24 rounded-lg" />
        <Skeleton className="h-9 w-28 rounded-lg" />
      </Block>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <Block i={1} className="hidden h-fit space-y-3 p-4 lg:block">
          <Skeleton className="h-3 w-20" />
          {[0, 1, 2, 3, 4, 5].map((k) => <Skeleton key={k} className="h-11 w-full rounded-lg" />)}
        </Block>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className={cn("skeleton-rise rounded-2xl border-2 border-dashed border-slate-200 p-5 dark:border-white/10", k === 0 && "md:col-span-2")} style={rise(2 + k)}>
              <Skeleton className="h-3.5 w-32" />
              <div className={cn("mt-5 flex items-end gap-2", k === 0 ? "h-40" : "h-28")}>
                {BARS.slice(k, k + 9).map((h, b) => (
                  <Skeleton key={b} className="flex-1 rounded-b-none rounded-t" style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  ),

  detail: () => (
    <>
      <div className="skeleton-rise space-y-4" style={rise(0)}>
        <Skeleton className="h-3 w-24" />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Skeleton className="h-12 w-12 rounded-xl" />
          <div className="flex-1 space-y-2.5">
            <Skeleton className="h-6 w-64 max-w-full rounded-lg" />
            <div className="flex gap-2">
              {[0, 1, 2].map((k) => <Skeleton key={k} className="h-5 w-16 rounded-full" />)}
            </div>
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-10 w-24 rounded-lg" />
            <Skeleton className="h-10 w-32 rounded-lg" />
          </div>
        </div>
      </div>
      <Tabs i={1} count={5} />
      <StatCards i={2} />
      <Block i={6} className="p-6"><CardTitle /><BarChart height="h-48" /></Block>
      <SkeletonTable i={7} rows={6} toolbar={false} />
    </>
  ),

  upload: () => (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <PageHeader actions={0} />
      <div className="skeleton-rise flex flex-col items-center rounded-3xl border-2 border-dashed border-slate-200 px-6 py-16 dark:border-white/10" style={rise(1)}>
        <Skeleton className="h-16 w-16 rounded-2xl" />
        <Skeleton className="mt-6 h-5 w-64 max-w-full rounded-lg" />
        <Skeleton className="mt-3 h-3 w-80 max-w-full" />
        <Skeleton className="mt-8 h-10 w-36 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[0, 1, 2].map((k) => (
          <Block key={k} i={2 + k} className="flex items-center gap-3 p-4">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-2.5 w-1/2" />
            </div>
          </Block>
        ))}
      </div>
    </div>
  ),

  board: () => (
    <>
      <PageHeader />
      <StatCards i={1} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((col) => (
          <div key={col} className="skeleton-rise space-y-3 rounded-2xl bg-slate-100/70 p-3 dark:bg-white/[0.02]" style={rise(5 + col)}>
            <div className="flex items-center justify-between px-1 py-1">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-5 w-7 rounded-full" />
            </div>
            {Array.from({ length: 4 - (col % 2) }, (_, k) => (
              <div key={k} className={cn(CARD, "space-y-3 p-4")}>
                <Skeleton className="h-3.5" style={w(col + k)} />
                <Skeleton className="h-2.5 w-1/2" />
                <div className="flex items-center justify-between pt-1">
                  <Skeleton className="h-6 w-6 rounded-full" />
                  <Skeleton className="h-2.5 w-12" />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  ),

  form: () => (
    <div className="mx-auto w-full max-w-xl">
      <Block i={0} className="p-8">
        <div className="flex justify-center gap-2">
          {[0, 1, 2].map((k) => <Skeleton key={k} className={cn("h-1.5 rounded-full", k === 0 ? "w-10" : "w-6")} />)}
        </div>
        <Skeleton className="mx-auto mt-8 h-6 w-56 rounded-lg" />
        <Skeleton className="mx-auto mt-3 h-3 w-72 max-w-full" />
        <FormFields fields={3} columns={1} />
        <Skeleton className="mt-8 h-11 w-full rounded-lg" />
      </Block>
    </div>
  ),
}

/**
 * The loading screen for a page. `bare` is for pages outside the dashboards
 * (no sidebar around them), where the skeleton fills the whole screen.
 */
export function PageSkeleton({
  variant = "dashboard",
  label = "Loading",
  bare = false,
}: {
  variant?: SkeletonVariant
  label?: string
  bare?: boolean
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "relative mx-auto w-full max-w-[1800px] p-4 pb-16 md:p-8",
        bare && "min-h-dvh bg-slate-50 dark:bg-background",
        variant === "form" && "flex items-center",
      )}
    >
      <span className="sr-only">{label}…</span>
      {/* A thin moving bar at the very top, so it's clear something is happening */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden">
        <div className="loading-bar h-full w-full bg-gradient-to-r from-transparent via-emerald-500 to-transparent" />
      </div>
      <div aria-hidden className="w-full space-y-6">{LAYOUTS[variant]()}</div>
    </div>
  )
}

/** Kept for the dashboards' own loading files. */
export function DashboardSkeleton({ label = "Loading your dashboard" }: { label?: string }) {
  return <PageSkeleton variant="dashboard" label={label} />
}
