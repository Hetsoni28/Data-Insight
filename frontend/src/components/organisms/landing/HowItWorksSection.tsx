"use client"

import { useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { cn } from "@/lib/utils"
import { FOCUS, Section, SectionHeading } from "./parts"

type Row = { key: string; cells: (string | null)[]; drop?: "duplicate" | "empty"; filled?: Record<number, string> }

const COLUMNS = ["order_id", "date", "region", "units", "revenue"]

const ROWS: Row[] = [
  { key: "1041", cells: ["1041", "3 Oct", "West", "14", "1,820.00"] },
  { key: "1042", cells: ["1042", "4 Oct", "West", null, "1,170.00"], filled: { 3: "10" } },
  { key: "1042-copy", cells: ["1042", "4 Oct", "West", null, "1,170.00"], drop: "duplicate" },
  { key: "1043", cells: ["1043", "5 Oct", null, "5", "640.50"], filled: { 2: "Unknown" } },
  { key: "blank", cells: [null, null, null, null, null], drop: "empty" },
  { key: "1044", cells: ["1044", "6 Oct", "North", "9", "1,233.00"] },
  { key: "1045", cells: ["1045", "7 Oct", "South", "11", "1,496.00"] },
]

const STEPS = [
  { found: "1 duplicate row", fixed: "1 duplicate row removed", text: "Order 1042 was in the file twice." },
  { found: "1 empty row", fixed: "1 empty row removed", text: "A blank line left between two exports." },
  { found: "2 gaps", fixed: "2 gaps filled", text: "Units get the column's median, 10. The region becomes “Unknown”, so nobody mistakes it for a real value." },
]

const COMPARISON = [
  { task: "Getting the data in", before: "Copy, paste, and fix last week's file", after: "Upload the file. Gaps and duplicates are found on arrival." },
  { task: "Answering a question", before: "Ask the analyst and wait", after: "Ask the Copilot and see the query behind the answer." },
  { task: "Making the report", before: "Rebuild the charts, paste them into slides", after: "Generate a draft, review it, approve it." },
  { task: "Sending it", before: "Somebody has to remember", after: "It goes out on its schedule, as PDF, Excel or both." },
]

export function HowItWorksSection() {
  const [cleaned, setCleaned] = useState(false)
  const reduced = useReducedMotion()
  const rows = cleaned ? ROWS.filter((row) => !row.drop) : ROWS

  return (
    <Section id="how-it-works" tone="tint">
      <SectionHeading title="Every file is checked before you build on it">
        Here is a small, messy one. You see what was wrong, what cleaning changed and why. Your original file stays as
        it was.
      </SectionHeading>

      <div className="mt-12 grid gap-10 lg:grid-cols-[1fr_320px] lg:gap-14">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="group" aria-label="Show the file" className="inline-flex border border-slate-300 bg-white p-0.5">
              {[
                { label: "As uploaded", value: false },
                { label: "After cleaning", value: true },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={cleaned === option.value}
                  onClick={() => setCleaned(option.value)}
                  className={cn(
                    "h-9 px-4 text-sm font-medium transition-colors",
                    FOCUS,
                    cleaned === option.value ? "bg-[#0b3d2b] text-white" : "text-slate-600 hover:text-slate-950",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="text-sm tabular-nums text-slate-600" aria-live="polite">
              october_orders.csv, {rows.length} rows
            </p>
          </div>

          <div className="mt-4 overflow-x-auto border border-slate-300 bg-white">
            <div role="table" aria-label="Example orders file" className="min-w-[560px] text-sm">
              <div role="row" className="grid grid-cols-5 border-b border-slate-300 bg-slate-100">
                {COLUMNS.map((column, i) => (
                  <span role="columnheader" key={column} className={cn("px-4 py-2.5 font-medium text-slate-700", i > 2 && "text-right")}>
                    {column}
                  </span>
                ))}
              </div>
              <AnimatePresence initial={false}>
                {rows.map((row) => (
                  <motion.div
                    role="row"
                    key={row.key}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: reduced ? 0 : 0.35, ease: [0.16, 1, 0.3, 1] }}
                    className="overflow-hidden"
                  >
                    <div className={cn("grid grid-cols-5 border-b border-slate-200", row.drop && "bg-amber-50")}>
                      {row.cells.map((cell, i) => {
                        const fix = cleaned ? row.filled?.[i] : undefined
                        return (
                          <span
                            role="cell"
                            key={i}
                            className={cn(
                              "h-10 px-4 py-2.5 tabular-nums transition-colors duration-300",
                              i > 2 && "text-right",
                              cell ? "text-slate-800" : "bg-amber-50 text-amber-800",
                              fix && "bg-emerald-50 font-medium text-emerald-800",
                            )}
                          >
                            {fix ?? cell ?? (row.drop === "empty" ? "" : "empty")}
                          </span>
                        )
                      })}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </div>
        </div>

        <ul className="space-y-6 self-center">
          {STEPS.map((step) => (
            <li key={step.found}>
              <p className="font-semibold text-slate-950">{cleaned ? step.fixed : step.found}</p>
              <p className="mt-1 text-pretty text-[15px] leading-relaxed text-slate-600">{step.text}</p>
            </li>
          ))}
        </ul>
      </div>

      <div id="comparison" className="mt-24 scroll-mt-24">
        <h3 className="text-2xl font-semibold tracking-[-0.02em] text-slate-950">The Monday report, before and after</h3>
        <div className="mt-6 hidden grid-cols-[1fr_1.3fr_1.6fr] gap-x-8 border-b border-slate-300 pb-3 text-sm text-slate-600 md:grid">
          <span />
          <span>By hand</span>
          <span className="font-medium text-emerald-800">With Data Insight</span>
        </div>
        <dl>
          {COMPARISON.map((row) => (
            <div key={row.task} className="grid gap-x-8 gap-y-1.5 border-b border-slate-200 py-5 md:grid-cols-[1fr_1.3fr_1.6fr]">
              <dt className="font-semibold text-slate-950">{row.task}</dt>
              <dd className="text-slate-600"><span className="sr-only">By hand: </span>{row.before}</dd>
              <dd className="text-slate-950"><span className="sr-only">With Data Insight: </span>{row.after}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  )
}
