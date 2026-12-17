import { cn } from "@/lib/utils"

/** A grey placeholder block with a soft light sweeping across it. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("skeleton-shimmer rounded-md bg-slate-200/70 dark:bg-white/[0.07]", className)}
      {...props}
    />
  )
}

export { Skeleton }
