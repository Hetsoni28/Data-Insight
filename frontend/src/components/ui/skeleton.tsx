import { cn } from "@/lib/utils"

/** A grey placeholder block with a soft light sweeping across it. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("skeleton-shimmer rounded-md bg-slate-100 dark:bg-white/6", className)}
      {...props}
    />
  )
}

export { Skeleton }
