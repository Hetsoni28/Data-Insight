import { Skeleton } from "@/components/ui/skeleton"

/** Delay for each block, so the page fills in from top to bottom. */
const rise = (i: number) => ({ animationDelay: `${i * 60}ms` })

const card = "rounded-2xl border border-slate-200/80 bg-white dark:border-white/[0.06] dark:bg-white/[0.02]"

// Fixed heights (not random), so the placeholder chart looks the same on every load
const BARS = [38, 52, 44, 63, 58, 71, 49, 66, 78, 61, 84, 74]

/**
 * The loading screen for every dashboard: the same shape as the real page
 * (banner, stat cards, chart, activity list), so nothing jumps when data arrives.
 */
export function DashboardSkeleton({ label = "Loading your dashboard" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="relative mx-auto w-full max-w-[1800px] space-y-6 p-4 pb-16 md:p-8">
      <span className="sr-only">{label}…</span>

      {/* A thin moving bar at the very top, so it's clear something is happening */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden">
        <div className="loading-bar h-full w-full bg-gradient-to-r from-transparent via-emerald-500 to-transparent" />
      </div>

      <div aria-hidden className="space-y-6">
        {/* Banner */}
        <div className={`${card} skeleton-rise flex flex-col gap-6 p-6 md:flex-row md:items-center md:justify-between md:p-8`} style={rise(0)}>
          <div className="space-y-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-8 w-72 max-w-full rounded-lg" />
            <Skeleton className="h-3.5 w-96 max-w-full" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-10 w-32 rounded-lg" />
            <Skeleton className="h-10 w-28 rounded-lg" />
          </div>
        </div>

        {/* Stat cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`${card} skeleton-rise p-5`} style={rise(i + 1)}>
              <div className="flex items-center justify-between">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-8 w-8 rounded-lg" />
              </div>
              <Skeleton className="mt-4 h-7 w-28 rounded-lg" />
              <Skeleton className="mt-3 h-3 w-20" />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          {/* Chart */}
          <div className={`${card} skeleton-rise p-6 xl:col-span-2`} style={rise(5)}>
            <div className="flex items-start justify-between">
              <div className="space-y-2.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>
            <div className="mt-8 flex h-64 items-end gap-2 sm:gap-3">
              {BARS.map((h, i) => (
                <Skeleton key={i} className="flex-1 rounded-t-md rounded-b-none" style={{ height: `${h}%` }} />
              ))}
            </div>
            <div className="mt-3 flex justify-between">
              {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-2.5 w-8" />)}
            </div>
          </div>

          {/* Activity list */}
          <div className={`${card} skeleton-rise p-6`} style={rise(6)}>
            <Skeleton className="h-4 w-32" />
            <div className="mt-6 space-y-5">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3" style={{ width: `${85 - (i % 3) * 15}%` }} />
                    <Skeleton className="h-2.5 w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
