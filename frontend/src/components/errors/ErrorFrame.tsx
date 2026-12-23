"use client"

import { motion, useReducedMotion } from "framer-motion"
import { Logo } from "@/components/atoms/Logo"
import { cn } from "@/lib/utils"

// Fast at the start, settling slowly: the one curve every move on these pages uses
export const SETTLE = [0.16, 1, 0.3, 1] as const

/** The page around an error: the logo, one column of text that starts high, and nothing else. */
export function ErrorFrame({ title, lead, children, actions }: {
  title: string
  lead: React.ReactNode
  children: React.ReactNode
  actions: React.ReactNode
}) {
  const still = useReducedMotion()
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <title>{`${title} | Data Insight`}</title>
      <header className="mx-auto w-full max-w-5xl px-6 py-5 sm:px-10">
        <Logo size={30} />
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 px-6 pb-16 pt-[min(14vh,7rem)] sm:px-10">
        <div className="w-full max-w-2xl">
          <motion.div
            initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: SETTLE }}
          >
            <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
            <p className="mt-3 max-w-prose text-pretty text-base text-muted-foreground">{lead}</p>
          </motion.div>
          <div className="mt-8">{children}</div>
          <motion.div
            className="mt-8 flex flex-wrap items-center gap-2"
            initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }}
            transition={{ delay: still ? 0 : 1.1, duration: 0.4 }}
          >
            {actions}
          </motion.div>
        </div>
      </main>
      <footer className="mx-auto w-full max-w-5xl px-6 py-5 text-xs text-muted-foreground sm:px-10">© {new Date().getFullYear()} Data Insight</footer>
    </div>
  )
}

export interface Line { label: string; value: React.ReactNode; tone?: "bad" }

/**
 * What was worked out, line by line, like the "how it was worked out" part of an AI answer.
 * A thin line reads down it once; each value is written as the line passes. Without motion it is just there.
 */
export function Ledger({ lines, caption, tone = "good" }: { lines: Line[]; caption: string; tone?: "good" | "bad" }) {
  const still = useReducedMotion()
  const step = 0.16
  return (
    <figure className="relative overflow-hidden border border-border bg-card">
      <figcaption className="border-b border-border px-4 py-2.5 text-sm font-medium">{caption}</figcaption>
      <dl className="divide-y divide-border">
        {lines.map((line, index) => (
          <div key={line.label} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
            <dt className="text-muted-foreground">{line.label}</dt>
            <motion.dd
              className={cn("min-w-0 break-words", line.tone === "bad" ? "text-red-700 dark:text-red-400" : "text-foreground")}
              initial={still ? false : { clipPath: "inset(-4px 100% -10px 0)" }} animate={{ clipPath: "inset(-4px 0% -10px 0)" }}
              transition={{ delay: 0.35 + index * step, duration: 0.55, ease: SETTLE }}
            >
              {line.value}
            </motion.dd>
          </div>
        ))}
      </dl>
      {!still && (
        <motion.span
          aria-hidden
          className={cn("pointer-events-none absolute inset-x-0 h-px", tone === "bad" ? "bg-red-600 dark:bg-red-400" : "bg-emerald-600 dark:bg-emerald-400")}
          initial={{ top: "2.6rem", opacity: 1 }} animate={{ top: "100%", opacity: 0 }}
          transition={{ delay: 0.3, duration: 0.35 + lines.length * step, ease: SETTLE, opacity: { delay: 0.3 + lines.length * step, duration: 0.3 } }}
        />
      )}
    </figure>
  )
}

/** A wavy line under the part of an address that does not exist, drawn after the panel is read. */
export function Squiggle({ children, delay }: { children: string; delay: number }) {
  const still = useReducedMotion()
  const waves = Math.max(3, Math.round(children.length * 1.4))
  const path = `M0 3 ${Array.from({ length: waves }, () => "q 2 -3 4 0 t 4 0").join(" ")}`
  return (
    <span className="relative inline-block whitespace-pre text-red-700 dark:text-red-400">
      {children}
      <svg aria-hidden viewBox={`0 0 ${waves * 8} 6`} preserveAspectRatio="none" className="absolute -bottom-1.5 left-0 h-1.5 w-full overflow-visible">
        <motion.path
          d={path} fill="none" stroke="currentColor" strokeWidth={1.4} vectorEffect="non-scaling-stroke"
          initial={still ? false : { pathLength: 0 }} animate={{ pathLength: 1 }}
          transition={{ delay, duration: 0.6, ease: SETTLE }}
        />
      </svg>
    </span>
  )
}
