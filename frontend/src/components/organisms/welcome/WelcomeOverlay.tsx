"use client"
import { useCallback, useEffect, useState } from "react"
import { motion, useReducedMotion } from "framer-motion"
import type { User } from "@/types"
import { cn } from "@/lib/utils"
import { Person } from "./Person"
import { EASE, RevealWords, SkipButton, firstNameOf, greeting, type Phase } from "./shared"
import { OwnerWelcome } from "./OwnerWelcome"

/* ───────────────────────── When to show it ───────────────────────── */

const FLAG = "di:welcome"

/** Call right after a sign-in, before going to the dashboard. */
export function markWelcome() {
  try { sessionStorage.setItem(FLAG, "1") } catch { /* storage blocked: just skip the welcome */ }
}

/** Drop a pending welcome, e.g. when the user is sent to set up first. */
export function clearWelcome() {
  try { sessionStorage.removeItem(FLAG) } catch { /* ignore */ }
}

function welcomePending() {
  try { return sessionStorage.getItem(FLAG) === "1" } catch { return false }
}

const ROLE_NAMES: Record<string, string> = {
  owner: "Platform owner",
  org_admin: "Organization admin",
  tenant_admin: "Organization admin",
  manager: "Manager",
  analyst: "Analyst",
  viewer: "Viewer",
}

/** How long each welcome stays before the dashboard shows (ms). */
const LENGTH = { member: 3800, admin: 4200, owner: 4800 } as const
const EXIT = { member: 650, admin: 650, owner: 1100 } as const

/* ───────────────────────── The overlay ───────────────────────── */

/**
 * The welcome after a sign-in: employees are greeted at an opening door,
 * organization admins in front of their organization's building, and the
 * platform owner gets a full-screen opening. It plays once per sign-in.
 */
export function WelcomeOverlay({ user }: { user?: User }) {
  // The layouts only render in the browser (after the sign-in check), so reading storage here is safe
  const [open, setOpen] = useState(welcomePending)
  const [phase, setPhase] = useState<Phase>("in")
  const reduce = useReducedMotion()

  const roleName: string = user?.role ?? ""
  const kind = roleName === "owner" ? "owner" : ["org_admin", "tenant_admin", "organization-admin"].includes(roleName) ? "admin" : "member"
  const length = reduce ? 1800 : LENGTH[kind]

  // Use the flag once, so a reload doesn't play it again
  useEffect(() => {
    if (open) { try { sessionStorage.removeItem(FLAG) } catch { /* ignore */ } }
  }, [open])

  const close = useCallback(() => setPhase("out"), [])

  useEffect(() => {
    if (!open || !user) return
    if (phase === "in") {
      const t = setTimeout(close, length)
      return () => clearTimeout(t)
    }
    const t = setTimeout(() => setOpen(false), reduce ? 300 : EXIT[kind])
    return () => clearTimeout(t)
  }, [open, user, phase, length, close, reduce, kind])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "Enter") close() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, close])

  if (!open || !user) return null

  const name = firstNameOf(user)
  const role = user.custom_role_name || ROLE_NAMES[user.role] || "Member"
  const org = user.tenant?.name

  if (kind === "owner") return <OwnerWelcome name={name} phase={phase} length={length} onSkip={close} />

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={`Welcome, ${name}`}
      className="fixed inset-0 z-[200] flex items-center justify-center overflow-hidden bg-white dark:bg-[#0b0b0c]"
      initial={{ opacity: 1 }}
      animate={phase === "out" ? { opacity: 0 } : { opacity: 1 }}
      transition={{ duration: 0.6, ease: EASE }}
      onClick={close}
    >
      <motion.div
        className="flex w-full max-w-5xl flex-col items-center gap-10 px-6 md:flex-row md:justify-center md:gap-16"
        animate={phase === "out" ? { y: -16, scale: 0.98 } : { y: 0, scale: 1 }}
        transition={{ duration: 0.6, ease: EASE }}
      >
        {kind === "admin" ? <AdminScene name={name} org={org} /> : <DoorScene name={name} />}

        <div className="max-w-md text-center md:text-left">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25, duration: 0.6, ease: EASE }}
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
          >
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
            </span>
            {role}
            {org && <span className="text-slate-400 dark:text-slate-500">· {org}</span>}
          </motion.div>

          <h1 className="mt-5 text-4xl font-semibold leading-[1.05] tracking-tight text-slate-900 md:text-5xl dark:text-white">
            <RevealWords text={`${greeting()},`} delay={0.45} className="block text-slate-400 dark:text-slate-500" />
            <RevealWords text={`${name}.`} delay={0.65} className="block" />
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.05, duration: 0.6, ease: EASE }}
            className="mt-4 text-[15px] leading-relaxed text-slate-500 dark:text-slate-400"
          >
            {kind === "admin"
              ? `Everything for ${org || "your organization"} is in one place: your team, your data and your billing.`
              : "Your workspace is ready. Pick up right where you left off."}
          </motion.p>

          <Progress length={length} />
        </div>
      </motion.div>

      <SkipButton onSkip={close} />
    </motion.div>
  )
}

function Progress({ length }: { length: number }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 1.2, duration: 0.5 }}
      className="mx-auto mt-8 flex max-w-[260px] items-center gap-3 md:mx-0"
    >
      <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
        <motion.div
          className="h-full origin-left rounded-full bg-emerald-500"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: length / 1000, ease: "linear" }}
        />
      </div>
      <span className="whitespace-nowrap text-xs font-medium text-slate-400">Opening your dashboard</span>
    </motion.div>
  )
}

function SpeechBubble({ text, delay, className }: { text: string; delay: number; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.6, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ delay, type: "spring", stiffness: 380, damping: 18 }}
      style={{ transformOrigin: "0% 100%" }}
      className={cn(
        "absolute whitespace-nowrap rounded-2xl rounded-bl-md border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.25)] dark:border-white/10 dark:bg-[#16181b] dark:text-white",
        className,
      )}
    >
      {text}
    </motion.div>
  )
}

/* ───────────────────────── Employee: the door opens ───────────────────────── */

function DoorScene({ name }: { name: string }) {
  const reduce = useReducedMotion()
  return (
    <div className="relative h-[300px] w-[230px] shrink-0" style={{ perspective: 900 }}>
      {/* Doorway, with the person standing inside */}
      <div className="absolute inset-x-4 bottom-3 top-0 overflow-hidden rounded-t-full border-[7px] border-[#23292F] bg-gradient-to-b from-emerald-50 to-white dark:border-slate-200 dark:from-emerald-500/10 dark:to-transparent">
        <motion.div
          className="absolute bottom-0 left-1/2 w-[150px] -translate-x-1/2"
          initial={reduce ? false : { y: 28, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.75, duration: 0.8, ease: EASE }}
        >
          <Person outfit="member" waveDelay={1.35} still={!!reduce} className="w-full" />
        </motion.div>
      </div>

      {/* The door swings open toward us */}
      <motion.div
        aria-hidden
        className="absolute inset-x-[23px] bottom-[19px] top-[7px] rounded-t-full border border-slate-200 bg-white shadow-[inset_0_0_0_10px_#F8FAFC] dark:border-white/10 dark:bg-[#1b1e22] dark:shadow-[inset_0_0_0_10px_#16181b]"
        style={{ transformOrigin: "0% 50%", backfaceVisibility: "visible" }}
        initial={{ rotateY: 0 }}
        animate={{ rotateY: reduce ? -100 : [0, -8, -104] }}
        transition={reduce ? { duration: 0 } : { delay: 0.35, duration: 1.3, times: [0, 0.2, 1], ease: [0.65, 0, 0.35, 1] }}
      >
        <div className="absolute inset-x-6 top-14 h-[38%] rounded-t-full border border-slate-200 dark:border-white/10" />
        <div className="absolute inset-x-6 bottom-6 h-[30%] rounded-md border border-slate-200 dark:border-white/10" />
        <div className="absolute right-4 top-1/2 h-3 w-3 rounded-full bg-[#23292F] dark:bg-slate-300" />
      </motion.div>

      {/* Floor and the light coming through the door */}
      <motion.div
        aria-hidden
        className="absolute -bottom-6 left-1/2 h-10 w-[240px] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgba(16,185,129,0.22),transparent)]"
        initial={{ opacity: 0, scaleX: 0.4 }}
        animate={{ opacity: 1, scaleX: 1 }}
        transition={{ delay: 0.9, duration: 0.9, ease: EASE }}
      />
      <div aria-hidden className="absolute inset-x-0 bottom-[9px] h-[3px] rounded-full bg-[#23292F] dark:bg-slate-200" />

      <SpeechBubble text={`Hi ${name}!`} delay={reduce ? 0.2 : 1.6} className="-right-16 top-12" />
    </div>
  )
}

/* ───────────────────────── Org admin: the building lights up ───────────────────────── */

// The order the windows light in: not row by row, so it feels like people arriving
const LIGHT_ORDER = [10, 4, 7, 1, 11, 5, 8, 2, 9, 0, 6, 3]
const TEAMMATES = new Set([1, 5, 7, 10])

function AdminScene({ name, org }: { name: string; org?: string }) {
  const reduce = useReducedMotion()
  const sign = (org || "Your organization").slice(0, 22)
  return (
    <div className="relative h-[300px] w-[310px] shrink-0">
      {/* The building */}
      <motion.div
        className="absolute bottom-3 right-0 w-[210px]"
        initial={reduce ? false : { y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.15, duration: 0.8, ease: EASE }}
      >
        <div className="relative h-7 rounded-t-xl bg-[#23292F] dark:bg-slate-200">
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.7, duration: 0.5, ease: EASE }}
            className="absolute -top-4 left-1/2 max-w-[180px] -translate-x-1/2 truncate rounded-md border border-slate-200 bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-700 shadow-sm dark:border-white/10 dark:bg-[#16181b] dark:text-slate-200"
          >
            {sign}
          </motion.div>
        </div>
        <div className="border-x border-b border-slate-200 bg-white px-4 pb-0 pt-4 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="grid grid-cols-3 gap-3">
            {Array.from({ length: 12 }, (_, i) => {
              const at = (reduce ? 0.2 : 0.9) + LIGHT_ORDER.indexOf(i) * (reduce ? 0 : 0.11)
              return (
                <motion.div
                  key={i}
                  className="relative h-[34px] overflow-hidden rounded-md"
                  initial={{ backgroundColor: "rgba(148,163,184,0.14)" }}
                  animate={{ backgroundColor: "rgba(16,185,129,0.16)" }}
                  transition={{ delay: at, duration: 0.35 }}
                >
                  <motion.div
                    className="absolute inset-x-0 top-0 h-[3px] bg-emerald-400"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ delay: at, duration: 0.4, ease: EASE }}
                  />
                  {TEAMMATES.has(i) && (
                    <motion.svg
                      viewBox="0 0 24 20"
                      className="absolute bottom-0 left-1/2 h-[22px] w-[26px] -translate-x-1/2 text-emerald-700/70 dark:text-emerald-300/70"
                      initial={{ y: 14 }}
                      animate={{ y: 0 }}
                      transition={{ delay: at + 0.15, duration: 0.5, ease: EASE }}
                    >
                      <circle cx="12" cy="7" r="4.2" fill="currentColor" />
                      <path d="M3 20 Q4 12.5 12 12.5 Q20 12.5 21 20 Z" fill="currentColor" />
                    </motion.svg>
                  )}
                </motion.div>
              )
            })}
          </div>
          {/* Entrance */}
          <div className="mx-auto mt-4 h-12 w-14 rounded-t-lg bg-[#23292F] p-1 dark:bg-slate-200">
            <motion.div
              className="h-full w-full rounded-t-md bg-emerald-300/70"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: reduce ? 0.2 : 2.2, duration: 0.5 }}
            />
          </div>
        </div>
      </motion.div>

      {/* The admin, stepping in from the left to wave */}
      <motion.div
        className="absolute bottom-3 left-0 w-[132px]"
        initial={reduce ? false : { x: -36, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ delay: 0.55, duration: 0.85, ease: EASE }}
      >
        <Person outfit="admin" waveDelay={1.45} still={!!reduce} className="w-full" />
      </motion.div>

      <div aria-hidden className="absolute inset-x-0 bottom-[9px] h-[3px] rounded-full bg-[#23292F] dark:bg-slate-200" />

      <SpeechBubble text={`Hi ${name}!`} delay={reduce ? 0.2 : 1.7} className="left-[96px] top-[52px]" />
    </div>
  )
}
