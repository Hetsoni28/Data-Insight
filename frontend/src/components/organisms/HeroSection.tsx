"use client"

import Link from "next/link"
import { motion, useReducedMotion } from "framer-motion"
import { ArrowRight, DatabaseBackup, KeyRound, ServerCog } from "lucide-react"
import { HeroProductDemo } from "@/components/organisms/hero/HeroProductDemo"
import { cn } from "@/lib/utils"

const LINES = [
  ["From", "raw", "spreadsheets"],
  ["to", "clear", "decisions."],
]
const EASE = [0.16, 1, 0.3, 1] as const

const PROOF = [
  { icon: KeyRound, label: "Role-based access" },
  { icon: DatabaseBackup, label: "Nightly backups" },
  { icon: ServerCog, label: "Own database on request" },
]

export function HeroSection() {
  const reduced = useReducedMotion()

  const rise = (delay: number) =>
    reduced
      ? {}
      : { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.7, ease: EASE, delay } }

  return (
    <section className="relative isolate overflow-hidden bg-white pb-20 pt-32 text-slate-950 sm:pt-36 lg:pb-28 lg:pt-40">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <motion.div {...rise(0.05)}>
            <Link
              href="/#excel-studio"
              className="group inline-flex items-center gap-2 rounded-full border border-emerald-200/80 bg-white/80 py-1 pl-1 pr-3 text-[12.5px] text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] backdrop-blur transition-colors hover:border-emerald-300 hover:text-slate-900"
            >
              <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white">AI Excel</span>
              A finished workbook from any dataset
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </motion.div>

          <h1 className="mt-7 text-[2.6rem] font-semibold leading-[1.04] tracking-[-0.035em] sm:text-6xl lg:text-[4.5rem]">
            {LINES.map((line, li) => (
              <span key={li} className={cn("block", li === 1 && "text-emerald-600")}>
                {line.map((word, wi) => {
                  const index = li * LINES[0].length + wi
                  return (
                    <span key={word} className="mr-[0.24em] inline-block overflow-hidden pb-[0.1em] align-bottom last:mr-0">
                      <motion.span
                        className="inline-block"
                        initial={reduced ? false : { y: "110%" }}
                        animate={{ y: 0 }}
                        transition={{ duration: 0.9, ease: EASE, delay: 0.12 + index * 0.06 }}
                      >
                        {word}
                      </motion.span>
                    </span>
                  )
                })}
              </span>
            ))}
          </h1>

          <motion.p {...rise(0.5)} className="mx-auto mt-6 max-w-xl text-[17px] leading-relaxed text-slate-600">
            Upload a file, ask questions in plain English, and share live dashboards and reports with your team.
            Every company&apos;s data stays its own.
          </motion.p>

          <motion.div {...rise(0.6)} className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/register"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-6 text-sm font-semibold text-white shadow-[0_1px_2px_rgba(6,78,59,0.2),0_8px_20px_-8px_rgba(5,150,105,0.55)] transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500/40 focus-visible:ring-offset-2 outline-none sm:w-auto"
            >
              Request access <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex h-11 w-full items-center justify-center rounded-md border border-slate-300 bg-white px-6 text-sm font-medium text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50 hover:text-slate-950 focus-visible:ring-2 focus-visible:ring-slate-400/40 outline-none sm:w-auto"
            >
              Sign in
            </Link>
          </motion.div>

          <motion.ul {...rise(0.7)} className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[13px] text-slate-500">
            {PROOF.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center gap-2">
                <Icon className="h-3.5 w-3.5 text-emerald-600" /> {label}
              </li>
            ))}
          </motion.ul>
        </div>

        <motion.div
          initial={reduced ? false : { opacity: 0, y: 48, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 1.1, ease: EASE, delay: 0.55 }}
          className="mt-16 sm:mt-20"
        >
          <HeroProductDemo />
        </motion.div>
      </div>
    </section>
  )
}
