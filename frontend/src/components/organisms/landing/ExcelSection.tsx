"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"
import { FOCUS, Section, SectionHeading } from "./parts"
import { MONTHS, dollars, number } from "./sampleData"

/** Rows and columns of each sheet. The first row is the header. */
function stats(name: string, values: number[], show: (n: number) => string, total = true) {
  const sum = values.reduce((a, b) => a + b, 0)
  return [name, total ? show(sum) : "", show(sum / values.length), show(Math.min(...values)), show(Math.max(...values)), "0"]
}
const whole = (n: number) => number(Math.round(n))

const SHEETS = [
  {
    name: "Numbers",
    rows: [
      ["Column", "Total", "Average", "Lowest", "Highest", "Empty cells"],
      stats("revenue", MONTHS.map((r) => r.revenue), whole),
      stats("customers", MONTHS.map((r) => r.customers), whole),
      stats("margin", MONTHS.map((r) => r.margin), (n) => n.toFixed(1), false),
    ],
  },
  {
    name: "Data",
    rows: [
      ["month", "revenue", "customers", "margin"],
      ...MONTHS.map((r) => [r.month, number(r.revenue), number(r.customers), r.margin.toFixed(1)]),
    ],
  },
  { name: "Over time", rows: null },
]

const CONTENTS = [
  "Key numbers and what the data shows", "What to do next", "Totals for each group, with charts",
  "Month by month, and a forecast", "Total, average, lowest and highest", "Unusual values to check",
  "Empty cells and double rows", "What each column holds", "Every row of the file",
]

const LETTERS = "ABCDEF"
const HEAD = "border border-slate-300 bg-slate-100 text-center text-xs font-normal text-slate-600"

function Grid({ rows }: { rows: string[][] }) {
  return (
    <table className="w-full min-w-[560px] border-collapse text-sm">
      <thead>
        <tr>
          <th className={cn(HEAD, "w-10 py-1")} />
          {rows[0].map((_, i) => <th key={i} className={cn(HEAD, "py-1")}>{LETTERS[i]}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            <th className={cn(HEAD, "py-1")}>{r + 1}</th>
            {row.map((cell, c) => (
              <td
                key={c}
                className={cn(
                  "border border-slate-200 px-3 py-1.5 tabular-nums",
                  c > 0 && "text-right",
                  r === 0 ? "bg-slate-50 font-medium text-slate-600" : "text-slate-800",
                )}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function TrendSheet() {
  const max = Math.max(...MONTHS.map((r) => r.revenue))
  return (
    <figure className="min-w-[560px] px-6 py-5">
      <figcaption className="text-sm font-medium text-slate-900">Revenue by month</figcaption>
      <div className="mt-6 flex h-72 items-end gap-3">
        {MONTHS.map((r) => (
          <div key={r.month} className="flex h-full flex-1 flex-col justify-end text-center">
            <span className="text-xs tabular-nums text-slate-600">{Math.round(r.revenue / 1000)}k</span>
            <div className={cn("mt-1.5", r.month === "Jul" ? "bg-amber-500" : "bg-emerald-600")} style={{ height: `${(r.revenue / max) * 84}%` }} />
            <span className="mt-2 text-xs text-slate-600">{r.month}</span>
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm text-slate-600">
        July stands out: {dollars(MONTHS[6].revenue)}, against {dollars(MONTHS[5].revenue)} the month before.
      </p>
    </figure>
  )
}

export function ExcelSection() {
  const [index, setIndex] = useState(1)
  const sheet = SHEETS[index]

  return (
    <Section id="excel-studio" tone="tint">
      <SectionHeading title="AI Excel builds the workbook for you">
        Give it a dataset and it returns a file your finance team can open, check and forward. These are three sheets
        from a small one.
      </SectionHeading>

      <div className="mt-12 border border-slate-300 bg-white">
        <p className="border-b border-slate-300 px-4 py-2.5 text-sm text-slate-700">Monthly sales 2024.xlsx</p>
        <div className="min-h-[460px] overflow-x-auto">
          {sheet.rows ? <Grid rows={sheet.rows} /> : <TrendSheet />}
        </div>
        <div role="group" aria-label="Sheets" className="flex overflow-x-auto border-t border-slate-300 bg-slate-100">
          {SHEETS.map((item, i) => (
            <button
              key={item.name}
              type="button"
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
              className={cn(
                "h-11 shrink-0 border-r border-slate-300 px-4 text-sm transition-colors",
                FOCUS,
                i === index ? "bg-white font-semibold text-emerald-800" : "text-slate-600 hover:bg-white/60 hover:text-slate-950",
              )}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-14 grid gap-12 md:grid-cols-[1.5fr_1fr] md:gap-16">
        <div>
          <h3 className="text-lg font-semibold text-slate-950">What comes in every workbook</h3>
          <ul className="mt-4 gap-x-10 text-slate-600 sm:columns-2">
            {CONTENTS.map((item) => <li key={item} className="break-inside-avoid border-b border-slate-200 py-2">{item}</li>)}
          </ul>
        </div>
        <div>
          <h3 className="text-lg font-semibold text-slate-950">Prefer to stay in Excel?</h3>
          <p className="mt-4 text-pretty leading-relaxed text-slate-600">
            The add-in opens beside your sheet. Ask about the workbook you have open, scan it for problems, or have it
            write the formula you need straight into the cell.
          </p>
        </div>
      </div>
    </Section>
  )
}
