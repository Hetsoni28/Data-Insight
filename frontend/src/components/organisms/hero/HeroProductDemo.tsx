"use client"

import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import {
  BarChart3, Bell, CalendarClock, Check, Database, FileSpreadsheet, FileText,
  LayoutDashboard, MessageSquare, Search, SendHorizontal,
} from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * The hero's product tour: a small, scripted copy of the app that plays the real
 * workflow (upload, profile, ask, share) in a loop. It pauses while the pointer is
 * on it or the hero is off screen, and shows a still version to people who ask for
 * reduced motion.
 */

const STAGES = [
  { label: "Upload", hint: "Drop in a spreadsheet", nav: "Datasets", crumb: "Upload dataset", ms: 5200 },
  { label: "Profile & clean", hint: "Types, gaps and fixes", nav: "Datasets", crumb: "Q4 sales.xlsx", ms: 5800 },
  { label: "Ask", hint: "Answers in plain English", nav: "AI Copilot", crumb: "AI Copilot", ms: 7800 },
  { label: "Share", hint: "Live, scheduled reports", nav: "Dashboard", crumb: "Sales overview", ms: 6400 },
] as const

const NAV = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Datasets", icon: Database },
  { label: "AI Copilot", icon: MessageSquare },
  { label: "Charts", icon: BarChart3 },
  { label: "Reports", icon: FileText },
]

const EASE = [0.16, 1, 0.3, 1] as const
const fmt = (n: number) => Math.round(n).toLocaleString("en-US")

/* ── Small timing helpers. Each panel mounts fresh, so its animation starts over. ── */

function useCountUp(target: number, run: boolean, delay = 0, duration = 1200) {
  const [value, setValue] = useState(0)
  useEffect(() => {
    if (!run) return
    let raf = 0
    const start = performance.now() + delay
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / duration))
      setValue(target * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, run, delay, duration])
  return run ? value : target
}

function useTyped(text: string, run: boolean, delay = 0, speed = 32) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!run) return
    let interval: ReturnType<typeof setInterval> | undefined
    const timeout = setTimeout(() => {
      interval = setInterval(() => {
        setCount((c) => {
          if (c >= text.length) {
            clearInterval(interval)
            return c
          }
          return c + 1
        })
      }, speed)
    }, delay)
    return () => {
      clearTimeout(timeout)
      if (interval) clearInterval(interval)
    }
  }, [text, run, delay, speed])
  return run ? text.slice(0, count) : text
}

function useAfter(ms: number, run: boolean) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!run) return
    const t = setTimeout(() => setDone(true), ms)
    return () => clearTimeout(t)
  }, [ms, run])
  return !run || done
}

function PanelHeader({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold tracking-tight text-slate-900">{title}</p>
        {sub && <p className="mt-0.5 truncate text-[12px] text-slate-500">{sub}</p>}
      </div>
      {right}
    </div>
  )
}

/* ── 1. Upload ── */

function UploadPanel({ run }: { run: boolean }) {
  const pct = useCountUp(100, run, 900, 2300)
  const uploaded = useAfter(3300, run)
  const rows = useCountUp(48210, run, 3400, 1300)

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Upload dataset" sub="CSV, Excel, JSON, TSV or Parquet. Large files go up in parts." />
      <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-5">
        <motion.div
          initial={run ? { y: -40, opacity: 0, rotate: -5 } : false}
          animate={{ y: 0, opacity: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 240, damping: 19, delay: 0.25 }}
          className="flex w-full max-w-sm items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.25)]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
            <FileSpreadsheet className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <p className="truncate text-[13px] font-semibold text-slate-900">Q4 sales.xlsx</p>
              <span className="text-[11px] tabular-nums text-slate-500">{uploaded ? "6.2 MB" : `${Math.round(pct)}%`}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </motion.div>

        <div className="mt-5 flex h-5 items-center text-[12.5px] text-slate-500">
          {uploaded ? (
            <motion.p initial={run ? { opacity: 0, y: 4 } : false} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-1.5">
              Reading rows
              <span className="font-semibold tabular-nums text-slate-900">{fmt(rows)}</span>
              {rows >= 48210 && <Check className="h-3.5 w-3.5 text-emerald-600" />}
            </motion.p>
          ) : (
            <p>Uploading…</p>
          )}
        </div>
      </div>
    </div>
  )
}

/* ── 2. Profile and clean ── */

const COLUMNS = [
  { name: "order_date", type: "Date", missing: "0%", bars: [3, 5, 4, 6, 5, 7, 8] },
  { name: "region", type: "Text · 4 values", missing: "0%", bars: [8, 6, 4, 3] },
  { name: "product", type: "Text · 38 values", missing: "0.1%", bars: [7, 6, 5, 4, 4, 3, 2] },
  { name: "units", type: "Number", missing: "0.4%", bars: [2, 4, 7, 8, 6, 3, 2] },
  { name: "revenue", type: "Currency", missing: "0%", bars: [2, 3, 5, 8, 7, 5, 3] },
  { name: "sales_rep", type: "Text · 61 values", missing: "2.1%", bars: [5, 5, 4, 5, 4, 5, 4] },
]
const FIXES = ["12 empty cells filled", "3 duplicate rows removed", "Dates put in one format"]

function ProfilePanel({ run }: { run: boolean }) {
  const score = useCountUp(98, run, 1300, 1400)
  const C = 2 * Math.PI * 30

  return (
    <div className="flex h-full flex-col">
      <PanelHeader
        title="Q4 sales.xlsx"
        sub="48,210 rows · 6 columns"
        right={<span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700">Ready</span>}
      />
      <div className="mt-4 grid min-h-0 flex-1 gap-4 sm:grid-cols-[1fr_196px]">
        <div className="overflow-hidden rounded-lg border border-slate-200">
          <div className="grid grid-cols-[1.2fr_1.3fr_0.8fr_0.6fr] gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[10.5px] font-medium uppercase tracking-[0.08em] text-slate-500">
            <span>Column</span><span>Type</span><span className="hidden sm:block">Spread</span><span className="text-right">Empty</span>
          </div>
          {COLUMNS.map((col, i) => (
            <motion.div
              key={col.name}
              initial={run ? { opacity: 0, x: -8 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.4, ease: EASE, delay: 0.15 + i * 0.12 }}
              className="grid grid-cols-[1.2fr_1.3fr_0.8fr_0.6fr] items-center gap-3 border-b border-slate-100 px-3 py-2 last:border-0"
            >
              <span className="truncate font-mono text-[11.5px] text-slate-800">{col.name}</span>
              <span className="truncate text-[11.5px] text-slate-500">{col.type}</span>
              <span className="hidden h-4 items-end gap-[2px] sm:flex">
                {col.bars.map((h, j) => (
                  <span key={j} className="w-[5px] rounded-[1px] bg-slate-300" style={{ height: `${h * 12}%` }} />
                ))}
              </span>
              <span className={cn("text-right text-[11.5px] tabular-nums", col.missing === "0%" ? "text-slate-400" : "text-amber-600")}>{col.missing}</span>
            </motion.div>
          ))}
        </div>

        <div className="hidden flex-col rounded-lg border border-slate-200 p-4 sm:flex">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 72 72" className="h-16 w-16 -rotate-90">
              <circle cx="36" cy="36" r="30" fill="none" stroke="#f1f5f9" strokeWidth="6" />
              <circle cx="36" cy="36" r="30" fill="none" stroke="#10b981" strokeWidth="6" strokeLinecap="round"
                strokeDasharray={C} strokeDashoffset={C * (1 - score / 100)} />
            </svg>
            <div>
              <p className="text-2xl font-semibold tabular-nums tracking-tight text-slate-900">{Math.round(score)}%</p>
              <p className="text-[11.5px] text-slate-500">Data quality</p>
            </div>
          </div>
          <ul className="mt-4 space-y-2">
            {FIXES.map((fix, i) => (
              <motion.li
                key={fix}
                initial={run ? { opacity: 0, y: 6 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 2.4 + i * 0.35 }}
                className="flex items-center gap-2 text-[12px] text-slate-600"
              >
                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-50">
                  <Check className="h-3 w-3 text-emerald-600" />
                </span>
                {fix}
              </motion.li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

/* ── 3. Ask ── */

const QUESTION = "Which region grew fastest this quarter?"
const ANSWER = "West, with revenue up 18.2% on Q3. Most of it came from new Enterprise accounts."
const REGIONS = [
  { name: "West", value: 18.2 },
  { name: "North", value: 11.4 },
  { name: "South", value: 7.9 },
  { name: "East", value: 4.1 },
]

function AskPanel({ run }: { run: boolean }) {
  const question = useTyped(QUESTION, run, 300, 34)
  const thinking = useAfter(1800, run)
  const answering = useAfter(2600, run)
  const answer = useTyped(ANSWER, run, 2600, 15)
  const showChart = useAfter(4000, run)
  const showAction = useAfter(5400, run)
  const typingQuestion = run && question.length < QUESTION.length

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-hidden">
        <div className="flex justify-end">
          <div className="max-w-[85%] rounded-2xl rounded-br-md bg-emerald-600 px-3.5 py-2 text-[13px] text-white">
            {question}
            {typingQuestion && <span className="ml-0.5 inline-block h-3.5 w-px translate-y-0.5 animate-pulse bg-white" />}
          </div>
        </div>

        {thinking && (
          <div className="flex gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
              <MessageSquare className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              {!answering ? (
                <div className="inline-flex gap-1 rounded-2xl rounded-tl-md bg-slate-100 px-3 py-2.5">
                  {[0, 1, 2].map((i) => (
                    <motion.span
                      key={i}
                      className="h-1.5 w-1.5 rounded-full bg-slate-400"
                      animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                      transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }}
                    />
                  ))}
                </div>
              ) : (
                <p className="pt-1 text-[13px] leading-relaxed text-slate-700">
                  <span className="font-semibold text-slate-900">{answer.slice(0, 4)}</span>
                  {answer.slice(4)}
                </p>
              )}

              {showChart && (
                <motion.div
                  initial={run ? { opacity: 0, y: 8 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: EASE }}
                  className="mt-3 rounded-lg border border-slate-200 p-3"
                >
                  <p className="text-[11px] font-medium text-slate-500">Revenue growth by region, Q4 vs Q3</p>
                  <div className="mt-2.5 space-y-2">
                    {REGIONS.map((r, i) => (
                      <div key={r.name} className="grid grid-cols-[44px_1fr_44px] items-center gap-2 text-[11.5px]">
                        <span className="text-slate-600">{r.name}</span>
                        <div className="h-2 rounded-full bg-slate-100">
                          <motion.div
                            className={cn("h-full rounded-full", i === 0 ? "bg-emerald-500" : "bg-slate-300")}
                            initial={run ? { width: 0 } : false}
                            animate={{ width: `${(r.value / 20) * 100}%` }}
                            transition={{ duration: 0.8, ease: EASE, delay: 0.15 + i * 0.12 }}
                          />
                        </div>
                        <span className="text-right tabular-nums text-slate-900">+{r.value}%</span>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {showAction && (
                <motion.div initial={run ? { opacity: 0 } : false} animate={{ opacity: 1 }} className="mt-2.5 flex gap-2">
                  <span className="rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white">Add to dashboard</span>
                  <span className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600">Explain</span>
                </motion.div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
        <span className="flex-1 truncate text-[12.5px] text-slate-400">Ask about Q4 sales.xlsx…</span>
        <SendHorizontal className="h-4 w-4 text-slate-400" />
      </div>
    </div>
  )
}

/* ── 4. Share ── */

const TREND = [3.1, 3.35, 3.28, 3.9, 4.32, 4.82]
const MONTHS = ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function SharePanel({ run }: { run: boolean }) {
  const revenue = useCountUp(4.82, run, 300, 1300)
  const orders = useCountUp(48210, run, 400, 1300)
  const avg = useCountUp(100, run, 500, 1300)
  const scheduled = useAfter(3300, run)

  const w = 300
  const h = 96
  const pts = TREND.map((v, i) => [(i / (TREND.length - 1)) * w, h - ((v - 2.8) / 2.2) * h] as const)
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ")
  const area = `${line} L${w},${h} L0,${h} Z`

  const kpis = [
    { label: "Revenue", value: `$${revenue.toFixed(2)}M`, delta: "+12.4%" },
    { label: "Orders", value: fmt(orders), delta: "+6.1%" },
    { label: "Avg. order", value: `$${Math.round(avg)}`, delta: "+5.9%" },
  ]

  return (
    <div className="relative flex h-full flex-col">
      <PanelHeader
        title="Sales overview"
        sub="Built from Q4 sales.xlsx"
        right={
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex -space-x-1.5">
              {["AK", "RS", "MJ"].map((i, n) => (
                <span key={i} className={cn("flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-semibold text-white ring-2 ring-white", ["bg-slate-700", "bg-slate-500", "bg-slate-400"][n])}>{i}</span>
              ))}
            </div>
            <span className="hidden text-[11.5px] text-slate-500 sm:inline">Shared with 6</span>
          </div>
        }
      />

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-lg border border-slate-200 p-2.5 sm:p-3">
            <p className="text-[10.5px] text-slate-500 sm:text-[11px]">{k.label}</p>
            <p className="mt-1 text-[15px] font-semibold tabular-nums tracking-tight text-slate-900 sm:text-lg">{k.value}</p>
            <p className="text-[10.5px] font-medium text-emerald-600">{k.delta}</p>
          </div>
        ))}
      </div>

      <div className="mt-2.5 flex min-h-0 flex-1 flex-col rounded-lg border border-slate-200 p-3">
        <p className="text-[11px] font-medium text-slate-500">Revenue by month ($M)</p>
        <svg viewBox={`0 -8 ${w} ${h + 16}`} preserveAspectRatio="none" className="mt-2 min-h-0 w-full flex-1 overflow-visible">
          <defs>
            <linearGradient id="hero-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#10b981" stopOpacity="0.16" />
              <stop offset="1" stopColor="#10b981" stopOpacity="0" />
            </linearGradient>
            <clipPath id="hero-line-wipe">
              <motion.rect
                x="0" y="-8" height={h + 16}
                initial={run ? { width: 0 } : false}
                animate={{ width: w }}
                transition={{ duration: 1.6, ease: EASE, delay: 0.3 }}
              />
            </clipPath>
          </defs>
          <motion.path d={area} fill="url(#hero-area)" initial={run ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 1.4, duration: 0.6 }} />
          <path
            d={line}
            fill="none"
            stroke="#059669"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            clipPath="url(#hero-line-wipe)"
          />
        </svg>
        <div className="mt-1 flex justify-between text-[10px] text-slate-400">
          {MONTHS.map((m) => <span key={m}>{m}</span>)}
        </div>
      </div>

      <AnimatePresence>
        {scheduled && (
          <motion.div
            initial={run ? { opacity: 0, y: 12, scale: 0.98 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.45, ease: EASE }}
            className="absolute bottom-3 right-3 flex max-w-[88%] items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-slate-900 shadow-[0_16px_40px_-14px_rgba(15,23,42,0.35)]"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-50"><CalendarClock className="h-4 w-4 text-emerald-600" /></span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-medium">Report scheduled</p>
              <p className="truncate text-[11px] text-slate-500">Every Monday, 09:00 · PDF to 6 people</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const PANELS = [UploadPanel, ProfilePanel, AskPanel, SharePanel]

/* ── The window and the step buttons ── */

export function HeroProductDemo() {
  const reduced = useReducedMotion()
  const run = !reduced
  const [stage, setStage] = useState(0)
  const stageRef = useRef(0)
  const progressRef = useRef(0)
  const pausedRef = useRef(false)
  const visibleRef = useRef(true)
  const barsRef = useRef<(HTMLSpanElement | null)[]>([])
  const rootRef = useRef<HTMLDivElement>(null)

  // Only play while the tour is on screen
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => { visibleRef.current = entry.isIntersecting }, { threshold: 0.15 })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Advance the steps, and draw each step's progress line without re-rendering
  useEffect(() => {
    if (!run) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(64, now - last)
      last = now
      if (!pausedRef.current && visibleRef.current && !document.hidden) {
        progressRef.current += dt / STAGES[stageRef.current].ms
        if (progressRef.current >= 1) {
          progressRef.current = 0
          stageRef.current = (stageRef.current + 1) % STAGES.length
          setStage(stageRef.current)
        }
      }
      barsRef.current.forEach((bar, i) => {
        if (bar) bar.style.transform = `scaleX(${i === stageRef.current ? progressRef.current : 0})`
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [run])

  const select = (i: number) => {
    stageRef.current = i
    progressRef.current = 0
    setStage(i)
  }

  const Panel = PANELS[stage]
  const current = STAGES[stage]

  return (
    <div
      className="relative mx-auto max-w-[1080px]"
      onPointerEnter={() => { pausedRef.current = true }}
      onPointerLeave={() => { pausedRef.current = false }}
    >
      <p className="sr-only">
        A short tour of Data Insight: upload a spreadsheet, see it profiled and cleaned, ask a question and get a
        chart, then share a live dashboard and schedule a report.
      </p>

      {/* A soft light behind the window */}
      <div aria-hidden className="pointer-events-none absolute -inset-x-10 -top-10 bottom-24 rounded-[40px] bg-emerald-400/15 blur-3xl" />

      <div
        ref={rootRef}
        aria-hidden
        className="relative overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_40px_90px_-30px_rgba(6,78,59,0.28)]"
      >
        {/* Top bar */}
        <div className="flex h-11 items-center gap-3 border-b border-slate-200 bg-white px-4">
          <span className="flex items-center gap-1.5 text-[12.5px] font-semibold tracking-tight text-slate-900">
            <span className="h-2 w-2 rounded-[3px] bg-emerald-500" />
            Data Insight
          </span>
          <span className="h-3.5 w-px bg-slate-200" />
          <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-slate-400">
            <span className="hidden sm:inline">Acme Corp</span>
            <span className="hidden sm:inline">/</span>
            <span>Main</span>
            <span>/</span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={current.crumb}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className="truncate font-medium text-slate-800"
              >
                {current.crumb}
              </motion.span>
            </AnimatePresence>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden h-7 w-44 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[11.5px] text-slate-400 md:flex">
              <Search className="h-3.5 w-3.5" /> Search… <span className="ml-auto text-[10px]">Ctrl K</span>
            </span>
            <Bell className="h-4 w-4 text-slate-400" />
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-[9.5px] font-semibold text-white">NP</span>
          </div>
        </div>

        <div className="grid h-[440px] grid-cols-1 sm:h-[460px] md:grid-cols-[188px_1fr]">
          {/* Sidebar */}
          <div className="hidden flex-col border-r border-slate-200 bg-slate-50/80 p-3 md:flex">
            <p className="px-2 pb-2 text-[10px] font-medium uppercase tracking-widest text-slate-400">Menu</p>
            {NAV.map(({ label, icon: Icon }) => {
              const active = label === current.nav
              return (
                <div key={label} className={cn("relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[12.5px]", active ? "font-medium text-slate-900" : "text-slate-500")}>
                  {active && (
                    <motion.span
                      layoutId="hero-nav-active"
                      className="absolute inset-0 rounded-md bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-slate-200"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    />
                  )}
                  {active && <span className="absolute -left-3 top-2 bottom-2 w-[2px] rounded-r bg-emerald-500" />}
                  <Icon className={cn("relative h-3.75 w-3.75", active ? "text-emerald-600" : "text-slate-400")} />
                  <span className="relative">{label}</span>
                </div>
              )
            })}
            <div className="mt-auto flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5">
              <span className="flex h-5 w-5 items-center justify-center rounded bg-emerald-50 text-[10px]">📊</span>
              <span className="text-[11.5px] font-medium text-slate-700">Main</span>
            </div>
          </div>

          {/* The step that is playing */}
          <div className="relative min-w-0 overflow-hidden bg-white p-4 sm:p-5 md:p-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={stage}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: EASE }}
                className="h-full"
              >
                <Panel run={run} />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Steps: show where the tour is, and let people jump to any step */}
      <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
        {STAGES.map((s, i) => {
          const active = i === stage
          return (
            <button
              key={s.label}
              type="button"
              onClick={() => select(i)}
              aria-pressed={active}
              aria-label={`Show step ${i + 1}: ${s.label}`}
              className="group text-left outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 rounded-sm"
            >
              <span className="relative block h-0.5 w-full overflow-hidden rounded-full bg-slate-200">
                <span
                  ref={(el) => { barsRef.current[i] = el }}
                  className={cn("absolute inset-0 origin-left bg-emerald-500", reduced && active ? "scale-x-100" : "scale-x-0")}
                />
              </span>
              <span className="mt-3 flex items-baseline gap-2">
                <span className={cn("font-mono text-[11px] transition-colors", active ? "text-emerald-600" : "text-slate-400")}>0{i + 1}</span>
                <span className={cn("text-sm font-medium transition-colors", active ? "text-slate-900" : "text-slate-500 group-hover:text-slate-800")}>{s.label}</span>
              </span>
              <span className={cn("mt-1 block pl-6 text-[12.5px] transition-colors", active ? "text-slate-500" : "text-slate-400")}>{s.hint}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
