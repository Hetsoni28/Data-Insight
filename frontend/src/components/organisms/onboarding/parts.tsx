"use client"
import { forwardRef } from "react"
import { motion } from "framer-motion"
import { ArrowRight, Check, ChevronDown, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { EASE, RevealWords } from "@/components/organisms/welcome/shared"
import { RAIL, type StepId } from "./data"

/* Small building blocks the onboarding steps are made of. */

/** Children fade up one after another when a step opens. */
export const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.15 } },
}

export const rise = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } },
}

export function StepHeading({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string
  title: string
  children?: React.ReactNode
}) {
  return (
    <div className="mb-9">
      <motion.p variants={rise} className="mb-4 font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">
        {eyebrow}
      </motion.p>
      <h1 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.025em] text-slate-900 sm:text-[40px] dark:text-white">
        <RevealWords text={title} delay={0.1} />
      </h1>
      {children && (
        <motion.p variants={rise} className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-500 dark:text-slate-400">
          {children}
        </motion.p>
      )}
    </div>
  )
}

export function FieldLabel({ htmlFor, children, optional }: { htmlFor?: string; children: React.ReactNode; optional?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="mb-2.5 flex items-baseline justify-between text-[13px] font-medium text-slate-700 dark:text-slate-300">
      {children}
      {optional && <span className="text-xs font-normal text-slate-400">Optional</span>}
    </label>
  )
}

/** A large text field with a line under it that fills in green when focused. */
export const LineInput = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function LineInput({ className, ...props }, ref) {
    return (
      <div className="group relative">
        <input
          ref={ref}
          {...props}
          className={cn(
            "peer w-full border-0 border-b border-slate-200 bg-transparent px-0 pb-3 pt-1 text-2xl font-medium tracking-tight text-slate-900 outline-none transition-colors placeholder:text-slate-300 dark:border-white/10 dark:text-white dark:placeholder:text-slate-600",
            className,
          )}
        />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left scale-x-0 bg-emerald-500 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] peer-focus:scale-x-100" />
      </div>
    )
  },
)

export function SelectField({
  id,
  value,
  onChange,
  options,
  className,
  label,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  className?: string
  label?: string
}) {
  return (
    <div className={cn("relative", className)}>
      <select
        id={id}
        aria-label={label}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="h-11 w-full cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 text-sm text-slate-800 outline-none transition-[border-color,box-shadow] hover:border-slate-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    </div>
  )
}

export function PrimaryButton({
  children,
  loading,
  loadingText,
  disabled,
  type = "submit",
  onClick,
  className,
}: {
  children: React.ReactNode
  loading?: boolean
  loadingText?: string
  disabled?: boolean
  type?: "submit" | "button"
  onClick?: () => void
  className?: string
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={cn(
        "group relative inline-flex h-12 items-center justify-center gap-2 overflow-hidden rounded-xl bg-emerald-600 px-6 text-[15px] font-semibold text-white shadow-[0_1px_0_rgba(255,255,255,0.25)_inset,0_8px_20px_-8px_rgba(5,150,105,0.55)] outline-none transition-[background-color,transform,opacity] hover:bg-emerald-700 focus-visible:ring-4 focus-visible:ring-emerald-500/30 active:scale-98.5 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none",
        className,
      )}
    >
      {loading ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" />
          {loadingText}
        </>
      ) : (
        <>
          {children}
          <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
        </>
      )}
    </button>
  )
}

export function GhostButton({ children, onClick, className }: { children: React.ReactNode; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-12 items-center justify-center rounded-xl px-5 text-sm font-medium text-slate-500 outline-none transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:ring-4 focus-visible:ring-slate-300/40 dark:hover:bg-white/5 dark:hover:text-white",
        className,
      )}
    >
      {children}
    </button>
  )
}

export function EnterHint() {
  return (
    <span className="hidden items-center gap-1.5 text-xs text-slate-400 sm:inline-flex">
      or press
      <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 shadow-[0_1px_0_#e2e8f0] dark:border-white/10 dark:bg-white/5">Enter ↵</kbd>
    </span>
  )
}

/** The four steps in a row, each with a bar that fills in as you go. */
export function StepRail({ current, skipped = [] }: { current: StepId; skipped?: StepId[] }) {
  const steps = RAIL.filter(s => !skipped.includes(s.id))
  const index = steps.findIndex(s => s.id === current)

  return (
    <ol className="grid gap-3" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Setup progress">
      {steps.map((s, i) => {
        const done = index > i
        const active = index === i
        return (
          <li key={s.id} aria-current={active ? "step" : undefined}>
            <div className="relative h-0.75 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
              <motion.span
                className={cn("absolute inset-0 origin-left rounded-full", done ? "bg-emerald-500" : "bg-slate-900 dark:bg-white")}
                initial={false}
                animate={{ scaleX: done || active ? 1 : 0 }}
                transition={{ duration: 0.7, ease: EASE }}
              />
            </div>
            <div className="mt-2.5 flex items-center gap-1.5 text-xs">
              {done ? (
                <Check className="h-3 w-3 text-emerald-600" strokeWidth={3} />
              ) : (
                <span className={cn("font-mono text-[10px]", active ? "text-slate-900 dark:text-white" : "text-slate-400")}>
                  {String(i + 1).padStart(2, "0")}
                </span>
              )}
              <span className={cn(
                "truncate transition-colors",
                active ? "font-semibold text-slate-900 dark:text-white" : done ? "text-slate-600 dark:text-slate-300" : "text-slate-400",
              )}>
                {s.label}
              </span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
