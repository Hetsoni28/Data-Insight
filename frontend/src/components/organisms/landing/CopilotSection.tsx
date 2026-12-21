"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"
import { FOCUS, Section, SectionHeading } from "./parts"
import { MONTHS, dollars, number } from "./sampleData"

const total = (from: number, to: number) => MONTHS.slice(from, to).reduce((sum, row) => sum + row.revenue, 0)
const QUARTERS = [0, 3, 6, 9].map((start, i) => ({ name: `Q${i + 1}`, revenue: total(start, start + 3) }))
const [q1, q2, q3, q4] = QUARTERS.map((q) => q.revenue)
const YEAR = q1 + q2 + q3 + q4
const [JUN, JUL, AUG] = MONTHS.slice(5, 8)
const HIGH_MARGIN = MONTHS.filter((row) => row.margin > 82).sort((a, b) => b.margin - a.margin)

const EXAMPLES = [
  {
    question: "Which quarter brought in the most revenue?",
    answer: `Q4, with ${dollars(q4)}. That is ${Math.round((q4 / q3 - 1) * 100)}% more than Q3 and ${Math.round((q4 / YEAR) * 100)}% of the whole year.`,
    columns: ["Quarter", "Revenue"],
    rows: [...QUARTERS].sort((a, b) => b.revenue - a.revenue).map((q) => [q.name, dollars(q.revenue)]),
    sql: "SELECT QUARTER(month) AS quarter, SUM(revenue) AS revenue\nFROM data\nGROUP BY quarter\nORDER BY revenue DESC",
  },
  {
    question: "What went wrong in July?",
    answer: `Revenue fell to ${dollars(JUL.revenue)}, down ${Math.round((1 - JUL.revenue / JUN.revenue) * 100)}% from June. Customers dropped from ${JUN.customers} to ${JUL.customers} and margin from ${JUN.margin}% to ${JUL.margin}%. All three recovered in August.`,
    columns: ["Month", "Revenue", "Customers", "Margin"],
    rows: [JUN, JUL, AUG].map((row) => [row.month, dollars(row.revenue), number(row.customers), `${row.margin}%`]),
    sql: "SELECT month, revenue, customers, margin\nFROM data\nWHERE month BETWEEN '2024-06-01' AND '2024-08-01'\nORDER BY month",
  },
  {
    question: "Which months had a margin above 82%?",
    answer: `Three: October, November and December. December was the highest, at ${HIGH_MARGIN[0].margin}%.`,
    columns: ["Month", "Margin"],
    rows: HIGH_MARGIN.map((row) => [row.month, `${row.margin}%`]),
    sql: "SELECT month, margin\nFROM data\nWHERE margin > 82\nORDER BY margin DESC",
  },
]

export function CopilotSection() {
  const [index, setIndex] = useState(0)
  const example = EXAMPLES[index]

  return (
    <Section id="copilot">
      <div className="grid gap-12 lg:grid-cols-[5fr_7fr] lg:gap-16">
        <div>
          <SectionHeading title="Ask a question, and see the query behind the answer">
            Type it the way you would say it. The Copilot writes a query, runs it on your data and explains the result,
            and your analyst can check the number.
          </SectionHeading>

          <div role="group" aria-label="Example questions" className="mt-10 border-t border-slate-200">
            {EXAMPLES.map((item, i) => (
              <button
                key={item.question}
                type="button"
                aria-pressed={i === index}
                onClick={() => setIndex(i)}
                className={cn(
                  "block w-full border-b border-slate-200 py-4 text-left text-[17px] transition-colors",
                  FOCUS,
                  i === index ? "font-semibold text-emerald-700" : "text-slate-600 hover:text-slate-950",
                )}
              >
                {item.question}
              </button>
            ))}
          </div>
          <p className="mt-6 text-sm leading-relaxed text-slate-600">
            Works with CSV, TSV, Excel, JSON and Parquet files.
          </p>
        </div>

        <div className="flex min-w-0 flex-col border border-slate-300 bg-white lg:min-h-[540px]" aria-live="polite">
          <div className="flex-1 p-6 sm:p-8">
            <p className="ml-auto w-fit max-w-[85%] bg-[#0b3d2b] px-4 py-2.5 text-[15px] text-white">{example.question}</p>
            <p className="mt-6 max-w-[56ch] text-pretty text-[17px] leading-relaxed text-slate-900">{example.answer}</p>

            <div className="mt-6 overflow-x-auto">
              <table className="w-full text-left text-[15px]">
                <thead>
                  <tr className="border-b border-slate-300 text-sm text-slate-600">
                    {example.columns.map((column, i) => (
                      <th key={column} className={cn("py-2 font-medium", i > 0 && "pl-6 text-right")}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {example.rows.map((row) => (
                    <tr key={row[0]} className="border-b border-slate-200">
                      {row.map((cell, i) => (
                        <td key={i} className={cn("py-2.5 tabular-nums", i > 0 ? "pl-6 text-right text-slate-900" : "text-slate-600")}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="border-t border-slate-300 bg-slate-50 p-6 sm:px-8">
            <p className="text-sm font-medium text-slate-700">The query it ran</p>
            <pre className="mt-3 overflow-x-auto font-[ui-monospace,Consolas,Menlo,monospace] text-[13px] leading-relaxed text-slate-800">{example.sql}</pre>
          </div>
        </div>
      </div>
    </Section>
  )
}
