import { cn } from "@/lib/utils"

/** One band of the landing page. */
export function Section({
  id,
  tone = "white",
  className,
  children,
}: {
  id?: string
  tone?: "white" | "tint"
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      className={cn(
        "scroll-mt-16 border-t border-slate-200 py-20 text-slate-900 sm:py-28",
        tone === "tint" ? "bg-slate-50" : "bg-white",
        className,
      )}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">{children}</div>
    </section>
  )
}

export function SectionHeading({
  title,
  className,
  children,
}: {
  title: string
  className?: string
  children?: React.ReactNode
}) {
  return (
    <div className={cn("max-w-2xl", className)}>
      <h2 className="text-balance text-3xl font-semibold leading-[1.12] tracking-[-0.03em] text-slate-950 sm:text-[2.6rem]">
        {title}
      </h2>
      {children && <p className="mt-4 text-pretty text-[17px] leading-relaxed text-slate-600">{children}</p>}
    </div>
  )
}

export const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
