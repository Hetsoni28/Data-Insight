// Fixed class sets for colored icons and cards. Tailwind only ships classes
// written out in full, so a class built at runtime like `bg-${color}-50` gets
// no style. Pick one of these colors instead.
export type Tint = "emerald" | "teal" | "amber" | "rose" | "slate"

export const TINTS: Record<Tint, { icon: string; iconStrong: string; glow: string; bar: string }> = {
  emerald: {
    icon: "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    iconStrong: "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400",
    glow: "group-hover:from-emerald-500/5",
    bar: "from-emerald-500 to-emerald-300",
  },
  teal: {
    icon: "bg-teal-50 dark:bg-teal-500/10 text-teal-600 dark:text-teal-400",
    iconStrong: "bg-teal-100 dark:bg-teal-500/20 text-teal-600 dark:text-teal-400",
    glow: "group-hover:from-teal-500/5",
    bar: "from-teal-500 to-teal-300",
  },
  amber: {
    icon: "bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400",
    iconStrong: "bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400",
    glow: "group-hover:from-amber-500/5",
    bar: "from-amber-500 to-amber-300",
  },
  rose: {
    icon: "bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400",
    iconStrong: "bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400",
    glow: "group-hover:from-rose-500/5",
    bar: "from-rose-500 to-rose-300",
  },
  slate: {
    icon: "bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300",
    iconStrong: "bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300",
    glow: "group-hover:from-slate-500/5",
    bar: "from-slate-500 to-slate-300",
  },
}
