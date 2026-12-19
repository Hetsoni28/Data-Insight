"use client"
import { useMemo } from "react"
import { AnimatePresence, LayoutGroup, motion } from "framer-motion"
import { Database, FileText, LayoutDashboard, Lock, Plus, Users } from "lucide-react"
import { cn } from "@/lib/utils"
import { EASE } from "@/components/organisms/welcome/shared"
import { Person } from "@/components/organisms/welcome/Person"
import { initials, slugify, type StepId, type WorkspaceDraft } from "./data"

/*
 * A small copy of the app on the right of the onboarding screen. It fills in
 * while the user types: the organization name in the sidebar and address bar,
 * the workspace with its icon and color, the people being invited. A green
 * outline moves to whatever the current step is changing.
 */

const AVATAR_TONES = ["#0F766E", "#B45309", "#4338CA", "#BE123C", "#0369A1"]
const BARS = [38, 52, 44, 61, 57, 70, 64, 78, 72, 86, 80, 94]

function alpha(hex: string, a: number) {
  return hex + Math.round(a * 255).toString(16).padStart(2, "0")
}

/** The green outline that glides to the part of the preview being edited. */
function Spot({ on, children, className }: { on: boolean; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("relative", className)}>
      {on && (
        <motion.span
          layoutId="preview-spot"
          className="pointer-events-none absolute -inset-1.5 rounded-xl border-[1.5px] border-emerald-500/70 bg-emerald-500/5"
          transition={{ type: "spring", stiffness: 260, damping: 30 }}
        />
      )}
      <div className="relative">{children}</div>
    </div>
  )
}

function Bar({ w, className }: { w: string; className?: string }) {
  return <span className={cn("block h-2 rounded-full bg-slate-200/80", className)} style={{ width: w }} />
}

export function LivePreview({
  stage,
  orgName,
  workspace,
  invites,
  you,
}: {
  stage: StepId
  orgName: string
  workspace: WorkspaceDraft
  invites: string[]
  you: string
}) {
  const slug = slugify(orgName)
  const live = stage === "ready"
  const tinted = stage === "workspace" || stage === "team" || live
  const color = workspace.color
  const shown = invites.slice(0, 4)
  const extra = invites.length - shown.length

  // The line over the bars, through the top of each bar
  const line = useMemo(() => {
    const step = 280 / BARS.length
    return BARS.map((h, i) => `${i === 0 ? "M" : "L"}${(i + 0.5) * step},${110 - h * 1.05}`).join(" ")
  }, [])

  return (
    <LayoutGroup>
      <div className="relative w-full max-w-160 [perspective:1600px]">
        <motion.div
          initial={{ opacity: 0, y: 28, rotateX: 10 }}
          animate={{ opacity: 1, y: 0, rotateX: 0 }}
          transition={{ duration: 0.9, ease: EASE }}
          className="overflow-hidden rounded-[18px] border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_40px_80px_-32px_rgba(15,23,42,0.28)] dark:border-white/10 dark:bg-slate-900"
        >
          {/* Window bar */}
          <div className="flex h-10 items-center gap-3 border-b border-slate-100 bg-slate-50/80 px-4 dark:border-white/5 dark:bg-white/3">
            <div className="flex gap-1.5">
              {[0, 1, 2].map(i => <span key={i} className="h-2.5 w-2.5 rounded-full bg-slate-200 dark:bg-white/10" />)}
            </div>
            <div className="mx-auto flex h-6 min-w-0 max-w-[62%] items-center gap-1.5 rounded-md bg-white px-3 font-mono text-[11px] text-slate-400 ring-1 ring-slate-200/70 dark:bg-white/5 dark:ring-white/10">
              <Lock className="h-3 w-3 shrink-0" />
              <span className="shrink-0">datainsight.app/</span>
              <span className={cn("truncate", slug ? "text-slate-700 dark:text-slate-200" : "text-slate-300 dark:text-slate-600")}>
                {slug || "your-organization"}
              </span>
            </div>
            <div className="flex w-12 justify-end">
              <AnimatePresence>
                {live && (
                  <motion.span
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.9, type: "spring", stiffness: 300, damping: 20 }}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20"
                  >
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
                      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    </span>
                    Live
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="flex h-100">
            {/* Sidebar */}
            <aside className="flex w-43 shrink-0 flex-col border-r border-slate-100 bg-slate-50/60 p-3 dark:border-white/5 dark:bg-white/2">
              <Spot on={stage === "org"}>
                <div className="flex items-center gap-2.5 p-1">
                  <motion.div
                    layout
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold tracking-wide",
                      orgName.trim() ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "border border-dashed border-slate-300 dark:border-white/15",
                    )}
                  >
                    {initials(orgName)}
                  </motion.div>
                  <div className="min-w-0 flex-1">
                    {orgName.trim()
                      ? <p className="truncate text-[13px] font-semibold text-slate-900 dark:text-white">{orgName}</p>
                      : <Bar w="80%" className="h-2.5" />}
                    <p className="mt-1 text-[10px] text-slate-400">Starter plan</p>
                  </div>
                </div>
              </Spot>

              <p className="mb-2 mt-6 px-1 font-mono text-[9px] uppercase tracking-[0.16em] text-slate-400">Workspaces</p>
              <Spot on={stage === "workspace"}>
                <div className={cn(
                  "flex items-center gap-2 rounded-lg p-1.5 transition-colors",
                  tinted && "bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/80 dark:bg-white/5 dark:ring-white/10",
                )}>
                  <motion.span
                    key={workspace.icon}
                    initial={{ scale: 0.4, rotate: -20 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: "spring", stiffness: 400, damping: 16 }}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[13px] transition-colors duration-500"
                    style={{ backgroundColor: alpha(color, tinted ? 0.16 : 0.06) }}
                  >
                    {tinted ? workspace.icon : ""}
                  </motion.span>
                  {tinted && workspace.name.trim()
                    ? <span className="truncate text-[12px] font-medium text-slate-800 dark:text-slate-200">{workspace.name}</span>
                    : <Bar w="65%" />}
                </div>
              </Spot>
              <div className="mt-1.5 flex items-center gap-2 p-1.5 text-[11px] text-slate-400">
                <Plus className="h-3.5 w-3.5" /> New workspace
              </div>

              <nav className="mt-6 space-y-0.5">
                {[
                  { icon: LayoutDashboard, label: "Overview" },
                  { icon: Database, label: "Datasets" },
                  { icon: FileText, label: "Reports" },
                  { icon: Users, label: "Team" },
                ].map((item, i) => (
                  <div
                    key={item.label}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px]",
                      i === 0 ? "bg-slate-200/50 font-medium text-slate-800 dark:bg-white/5 dark:text-slate-200" : "text-slate-500",
                    )}
                  >
                    <item.icon className="h-3.5 w-3.5" /> {item.label}
                  </div>
                ))}
              </nav>

              <div className="mt-auto flex items-center gap-2 border-t border-slate-100 px-1 pt-3 dark:border-white/5">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-[9px] font-bold text-white">{you}</span>
                <span className="text-[11px] text-slate-500">You</span>
              </div>
            </aside>

            {/* Main area */}
            <div className="min-w-0 flex-1 p-5">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {tinted && workspace.name.trim()
                    ? <p className="truncate text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">{workspace.name}</p>
                    : <Bar w="120px" className="h-3" />}
                  <p className="mt-1.5 truncate text-[11px] text-slate-400">
                    Overview{orgName.trim() ? ` · ${orgName}` : ""}
                  </p>
                </div>
                <Spot on={stage === "team"}>
                  <div className="flex items-center p-0.5">
                    <span className="z-10 flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white ring-2 ring-white dark:ring-slate-900">{you}</span>
                    <AnimatePresence initial={false}>
                      {shown.map((email, i) => (
                        <motion.span
                          key={email}
                          initial={{ scale: 0, x: -10 }}
                          animate={{ scale: 1, x: 0 }}
                          exit={{ scale: 0, opacity: 0 }}
                          transition={{ type: "spring", stiffness: 420, damping: 22 }}
                          className="-ml-2 flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold uppercase text-white ring-2 ring-white dark:ring-slate-900"
                          style={{ backgroundColor: AVATAR_TONES[i % AVATAR_TONES.length], zIndex: 9 - i }}
                        >
                          {email[0]}
                        </motion.span>
                      ))}
                    </AnimatePresence>
                    {extra > 0 && (
                      <span className="-ml-2 flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600 ring-2 ring-white">+{extra}</span>
                    )}
                    <span className="ml-2 rounded-md border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-500 dark:border-white/10">Invite</span>
                  </div>
                </Spot>
              </div>

              {/* Figures */}
              <div className="grid grid-cols-3 gap-2.5">
                {[0, 1, 2].map(i => (
                  <div key={i} className="rounded-xl border border-slate-100 p-3 dark:border-white/5">
                    <Bar w="55%" className="h-1.5" />
                    <motion.span
                      className="mt-3 block h-3.5 rounded-md"
                      animate={{ width: live ? ["40%", `${62 - i * 9}%`] : "40%", backgroundColor: tinted ? alpha(color, live ? 0.85 : 0.3) : "#E2E8F0" }}
                      transition={{ duration: 0.8, delay: live ? 0.3 + i * 0.12 : 0, ease: EASE }}
                    />
                  </div>
                ))}
              </div>

              {/* Chart */}
              <div className="mt-2.5 rounded-xl border border-slate-100 p-3.5 dark:border-white/5">
                <div className="mb-3 flex items-center justify-between">
                  <Bar w="90px" />
                  <Bar w="40px" className="h-1.5" />
                </div>
                <svg viewBox="0 0 280 110" className="h-29.5 w-full" preserveAspectRatio="none">
                  {BARS.map((h, i) => {
                    const step = 280 / BARS.length
                    return (
                      <motion.rect
                        key={i}
                        x={i * step + step * 0.2}
                        width={step * 0.6}
                        rx={2.5}
                        initial={false}
                        animate={{
                          height: live ? h : h * 0.45,
                          y: 110 - (live ? h : h * 0.45),
                          fill: tinted ? alpha(color, live ? 0.35 + i * 0.05 : 0.22) : "#EEF2F6",
                        }}
                        transition={{ duration: 0.9, delay: live ? 0.25 + i * 0.05 : 0, ease: EASE }}
                      />
                    )
                  })}
                  <AnimatePresence>
                    {live && (
                      <motion.path
                        d={line}
                        fill="none"
                        stroke={color}
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ delay: 1, duration: 1.2, ease: EASE }}
                      />
                    )}
                  </AnimatePresence>
                </svg>
              </div>

              {/* Rows */}
              <div className="mt-2.5 space-y-2.5 rounded-xl border border-slate-100 p-3.5 dark:border-white/5">
                {[70, 52, 61].map((w, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <span className="h-2 w-2 rounded-full transition-colors duration-500" style={{ backgroundColor: tinted ? alpha(color, 0.6) : "#E2E8F0" }} />
                    <Bar w={`${w}%`} className="h-1.5" />
                    <Bar w="12%" className="ml-auto h-1.5" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </motion.div>

        <div className="mt-4 flex items-center justify-between px-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-slate-400">
          <span>{live ? "Your workspace" : "Preview"}</span>
          <span>{live ? "Ready to use" : "Updates as you type"}</span>
        </div>
      </div>
    </LayoutGroup>
  )
}

/** What the right side shows on the first screen: a person saying hello. */
export function Greeter({ firstName }: { firstName: string }) {
  return (
    <div className="relative flex w-full max-w-105 flex-col items-center">
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.92 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 1.1, type: "spring", stiffness: 260, damping: 22 }}
        className="relative mb-4 self-end rounded-2xl rounded-br-md border border-slate-200 bg-white px-4 py-3 text-sm leading-snug text-slate-700 shadow-[0_12px_32px_-16px_rgba(15,23,42,0.25)] dark:border-white/10 dark:bg-slate-900 dark:text-slate-200"
      >
        Hi {firstName}! I&apos;ll help you get set up.
        <span className="mt-0.5 block text-xs text-slate-400">It takes about two minutes.</span>
      </motion.div>
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35, duration: 0.9, ease: EASE }}
        className="relative w-57.5"
      >
        <Person outfit="admin" waveDelay={1.3} className="w-full" />
      </motion.div>
      <motion.span
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ delay: 0.2, duration: 0.9, ease: EASE }}
        className="mt-[-6px] h-0.75 w-75 rounded-full bg-slate-800/90 dark:bg-slate-200"
      />
    </div>
  )
}
