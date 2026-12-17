import Image from "next/image"

/** Full-screen loader: the logo mark with a thin moving bar. */
export function BrandLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-dvh w-full items-center justify-center bg-white dark:bg-background">
      <span className="sr-only">{label}…</span>
      <div aria-hidden className="skeleton-rise flex flex-col items-center gap-5">
        <Image src="/icon.svg" alt="" width={44} height={44} priority className="h-11 w-11" />
        <div className="h-0.5 w-28 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
          <div className="loading-bar h-full w-full rounded-full bg-emerald-500" />
        </div>
      </div>
    </div>
  )
}
