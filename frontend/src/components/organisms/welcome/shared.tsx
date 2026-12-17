"use client"
import { motion, useReducedMotion } from "framer-motion"
import type { User } from "@/types"
import { cn } from "@/lib/utils"

/* ───────────────────────── Shared helpers ───────────────────────── */

export const EASE = [0.22, 1, 0.36, 1] as const
export type Phase = "in" | "out"

export function greeting(now = new Date()) {
  const h = now.getHours()
  if (h < 5) return "Working late"
  if (h < 12) return "Good morning"
  if (h < 17) return "Good afternoon"
  return "Good evening"
}

export function firstNameOf(user: User) {
  const name = user.full_name?.trim().split(/\s+/)[0] || user.email.split("@")[0]
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** Each word slides up out of a mask, one after another. */
export function RevealWords({ text, delay = 0, className }: { text: string; delay?: number; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <span className={className}>
      {text.split(" ").map((word, i) => (
        <span key={i} className="inline-block overflow-hidden pb-[0.08em] align-bottom">
          <motion.span
            className="inline-block"
            initial={reduce ? { opacity: 0 } : { y: "105%" }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            transition={{ delay: delay + i * 0.08, duration: 0.7, ease: EASE }}
          >
            {word}
            {i < text.split(" ").length - 1 && " "}
          </motion.span>
        </span>
      ))}
    </span>
  )
}

export function SkipButton({ onSkip, dark = false }: { onSkip: () => void; dark?: boolean }) {
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.8 }}
      onClick={(e) => { e.stopPropagation(); onSkip() }}
      className={cn(
        "absolute bottom-6 right-6 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
        dark
          ? "text-white/50 hover:bg-white/5 hover:text-white"
          : "text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/5 dark:hover:text-white",
      )}
    >
      Skip
      <kbd className={cn("rounded border px-1.5 py-0.5 font-mono text-[10px]", dark ? "border-white/15" : "border-slate-200 dark:border-white/15")}>Esc</kbd>
    </motion.button>
  )
}
