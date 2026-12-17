"use client"

/**
 * The panel beside each sign-in form. Each page gets its own short, honest
 * animation of what happens next, built from the real product's pieces.
 */
import { useEffect, useState } from "react"
import { animate, motion, useReducedMotion } from "framer-motion"
import {
  BarChart3,
  CalendarClock,
  Check,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Mail,
  MessageSquareText,
  ShieldCheck,
  Upload,
  Users,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { EASE } from "./AuthUI"

export type ShowcaseVariant = "login" | "register" | "forgot-password" | "reset-password" | "verify-email" | "invite"

const rise = (delay: number, reduced: boolean | null) =>
  reduced
    ? {}
    : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.7, ease: EASE, delay } }

function CountUp({ to, prefix = "", suffix = "", decimals = 0, delay = 0 }: { to: number; prefix?: string; suffix?: string; decimals?: number; delay?: number }) {
  const reduced = useReducedMotion()
  const [value, setValue] = useState(reduced ? to : 0)
  useEffect(() => {
    if (reduced) return
    const controls = animate(0, to, { duration: 1.4, ease: EASE, delay, onUpdate: setValue })
    return () => controls.stop()
  }, [to, delay, reduced])
  return <>{prefix}{value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</>
}

/* ── Sign in: the dashboard you come back to ───────────────────────────────── */

function DashboardGlimpse() {
  const reduced = useReducedMotion()
  const points = [30, 38, 34, 46, 44, 58, 63, 72]
  const w = 300, h = 90
  const xy = points.map((p, i) => [(i / (points.length - 1)) * w, h - (p / 80) * h] as const)
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ")

  return (
    <div className="relative w-full max-w-[420px]">
      <motion.div {...rise(0.15, reduced)} className="rounded-xl border border-slate-200 bg-white p-5 shadow-[0_24px_60px_-30px_rgba(15,23,42,0.25)]">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[12px] font-medium text-slate-500">Sales overview</p>
            <p className="mt-1 text-[26px] font-semibold tracking-tight text-slate-950"><CountUp to={4.82} prefix="$" suffix="M" decimals={2} delay={0.4} /></p>
          </div>
          <span className="rounded-full bg-emerald-50 px-2 py-1 text-[11.5px] font-medium text-emerald-700">+12.4%</span>
        </div>
        <svg viewBox={`0 -6 ${w} ${h + 12}`} className="mt-4 h-24 w-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id="auth-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#10b981" stopOpacity="0.18" />
              <stop offset="1" stopColor="#10b981" stopOpacity="0" />
            </linearGradient>
          </defs>
          <motion.path d={`${line} L${w} ${h} L0 ${h} Z`} fill="url(#auth-area)" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2, duration: 0.6 }} />
          <motion.path d={line} fill="none" stroke="#059669" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"
            initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.5, ease: EASE, delay: 0.45 }} />
          <motion.circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r="4" fill="#059669" stroke="#fff" strokeWidth="2"
            initial={reduced ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 1.9, type: "spring", stiffness: 400, damping: 18 }} />
        </svg>
        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-4">
          {[["Orders", 48210, ""], ["Avg. order", 100, "$"], ["Regions", 4, ""]].map(([label, to, prefix], i) => (
            <div key={label as string}>
              <p className="text-[11px] text-slate-500">{label}</p>
              <p className="text-[14px] font-semibold text-slate-900"><CountUp to={to as number} prefix={prefix as string} delay={0.5 + i * 0.1} /></p>
            </div>
          ))}
        </div>
      </motion.div>

      <motion.div
        {...rise(1.6, reduced)}
        className="absolute -bottom-14 left-8 flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-3 shadow-[0_18px_40px_-20px_rgba(15,23,42,0.35)]"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-md bg-emerald-50 text-emerald-600"><CalendarClock className="h-4 w-4" /></span>
        <div>
          <p className="text-[12.5px] font-medium text-slate-900">Weekly report sent</p>
          <p className="text-[11.5px] text-slate-500">Monday, 09:00 · 6 people</p>
        </div>
      </motion.div>

      <motion.div
        {...rise(2.1, reduced)}
        className="absolute -right-5 -top-5 flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 shadow-[0_12px_30px_-16px_rgba(15,23,42,0.35)]"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-[9.5px] font-semibold text-white">AI</span>
        <span className="text-[12px] text-slate-700">West grew fastest, <span className="font-semibold text-emerald-700">+18.2%</span></span>
      </motion.div>
    </div>
  )
}

/* ── Steps that light up one by one ─────────────────────────────────────────── */

type Step = { icon: React.ElementType; title: string; text: string }

function StepList({ steps }: { steps: Step[] }) {
  const reduced = useReducedMotion()
  const [active, setActive] = useState(reduced ? steps.length : 0)

  useEffect(() => {
    if (reduced) return
    const timers = steps.map((_, i) => setTimeout(() => setActive(i + 1), 700 + i * 900))
    return () => timers.forEach(clearTimeout)
  }, [steps, reduced])

  return (
    <ol className="relative w-full max-w-[400px]">
      {/* The line that fills as each step completes */}
      <span aria-hidden className="absolute bottom-6 left-[19px] top-6 w-px bg-slate-200" />
      <motion.span
        aria-hidden
        className="absolute left-[19px] top-6 w-px origin-top bg-emerald-500"
        style={{ bottom: 24 }}
        initial={false}
        animate={{ scaleY: steps.length > 1 ? Math.min(1, Math.max(0, (active - 1) / (steps.length - 1))) : 1 }}
        transition={{ duration: 0.8, ease: EASE }}
      />
      {steps.map(({ icon: Icon, title, text }, i) => {
        const done = active > i
        return (
          <motion.li key={title} {...rise(0.1 + i * 0.12, reduced)} className="relative flex gap-4 pb-7 last:pb-0">
            <motion.span
              initial={false}
              animate={{ scale: done ? 1 : 0.92 }}
              className={cn(
                "relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors duration-500",
                done ? "border-emerald-500 bg-emerald-500 text-white shadow-[0_0_0_6px_rgba(16,185,129,0.12)]" : "border-slate-200 bg-white text-slate-400",
              )}
            >
              {done ? <Check className="h-4 w-4" strokeWidth={2.5} /> : <Icon className="h-4 w-4" />}
            </motion.span>
            <div className="pt-1.5">
              <p className={cn("text-[14.5px] font-medium transition-colors duration-500", done ? "text-slate-900" : "text-slate-500")}>{title}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500">{text}</p>
            </div>
          </motion.li>
        )
      })}
    </ol>
  )
}

/* ── The invitation card ────────────────────────────────────────────────────── */

function InviteCard({ orgName, role }: { orgName?: string; role?: string }) {
  const reduced = useReducedMotion()
  const initials = (orgName || "Team").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()
  return (
    <div className="w-full max-w-[400px]">
      <motion.div {...rise(0.15, reduced)} className="rounded-xl border border-slate-200 bg-white p-6 shadow-[0_24px_60px_-30px_rgba(15,23,42,0.25)]">
        <div className="flex items-center gap-3.5">
          <motion.span
            initial={reduced ? false : { rotate: -8, scale: 0.8 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 16, delay: 0.3 }}
            className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-600 text-[16px] font-semibold text-white"
          >
            {initials}
          </motion.span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-slate-500">You&apos;re invited to</p>
            <p className="truncate text-[18px] font-semibold tracking-tight text-slate-950">{orgName || "your team"}</p>
          </div>
        </div>
        <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-5 text-[13px]">
          {[
            [Users, "Your role", role ? role.replace(/_/g, " ") : "Set by your admin"],
            [BarChart3, "You'll see", "Your team's dashboards and reports"],
            [ShieldCheck, "Your data", "Stays inside this workspace"],
          ].map(([Icon, k, v], i) => {
            const I = Icon as React.ElementType
            return (
              <motion.div key={k as string} {...rise(0.45 + i * 0.12, reduced)} className="flex items-start gap-2.5">
                <I className="mt-px h-4 w-4 shrink-0 text-emerald-600" />
                <span className="w-20 shrink-0 text-slate-500">{k as string}</span>
                <span className="font-medium leading-snug text-slate-800">{v as string}</span>
              </motion.div>
            )
          })}
        </div>
      </motion.div>
    </div>
  )
}

/* ── Copy per page ──────────────────────────────────────────────────────────── */

const COPY: Record<ShowcaseVariant, { title: string; text: string }> = {
  login: { title: "Your numbers, where you left them.", text: "Dashboards stay live, scheduled reports keep going out, and your datasets are ready for the AI Copilot." },
  register: { title: "Start with one spreadsheet.", text: "Ask for access once. After the platform owner approves it, you sign in with this email and password." },
  "forgot-password": { title: "Back in, in under a minute.", text: "Instead of a reset link, you get a short code by email that only works for 10 minutes." },
  "reset-password": { title: "Back in, in under a minute.", text: "Instead of a reset link, you get a short code by email that only works for 10 minutes." },
  "verify-email": { title: "One quick check.", text: "Confirming your email keeps your workspace and reports going to the right person." },
  invite: { title: "Your team saved you a seat.", text: "Set your name and a password and you go straight to your dashboard. No extra setup." },
}

const RESET_STEPS: Step[] = [
  { icon: Mail, title: "We email you a 6-digit code", text: "It works for 10 minutes." },
  { icon: KeyRound, title: "You choose a new password", text: "Right here, on this page." },
  { icon: LogOut, title: "Other devices are signed out", text: "Anyone using your old password is logged out." },
]

const REGISTER_STEPS: Step[] = [
  { icon: Upload, title: "Upload a spreadsheet", text: "Excel, CSV, JSON or Parquet." },
  { icon: MessageSquareText, title: "Ask in plain English", text: "Get answers and charts in seconds." },
  { icon: FileSpreadsheet, title: "Share and schedule", text: "Live dashboards and reports for your team." },
]

const VERIFY_STEPS: Step[] = [
  { icon: Mail, title: "Check your inbox", text: "The code is valid for 5 minutes." },
  { icon: KeyRound, title: "Enter the 6 digits", text: "Paste works too." },
  { icon: BarChart3, title: "Open your dashboard", text: "You're signed in straight away." },
]

export function AuthShowcase({ variant, orgName, role }: { variant: ShowcaseVariant; orgName?: string; role?: string }) {
  const reduced = useReducedMotion()
  const copy = COPY[variant]
  return (
    <div className="flex h-full w-full flex-col items-center justify-center px-10 py-16 xl:px-16">
      <div className="w-full max-w-[440px]">
        <motion.h2 {...rise(0.05, reduced)} className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-slate-950">
          {copy.title}
        </motion.h2>
        <motion.p {...rise(0.12, reduced)} className="mt-3 max-w-[400px] text-[15px] leading-relaxed text-slate-500">
          {copy.text}
        </motion.p>
        <div className="mt-12 flex justify-center">
          {variant === "login" && <DashboardGlimpse />}
          {variant === "register" && <StepList steps={REGISTER_STEPS} />}
          {(variant === "forgot-password" || variant === "reset-password") && <StepList steps={RESET_STEPS} />}
          {variant === "verify-email" && <StepList steps={VERIFY_STEPS} />}
          {variant === "invite" && <InviteCard orgName={orgName} role={role} />}
        </div>
      </div>
    </div>
  )
}
