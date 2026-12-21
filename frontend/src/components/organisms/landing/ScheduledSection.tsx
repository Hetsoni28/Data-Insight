"use client"

import { useState } from "react"
import { FileSpreadsheet, FileText } from "lucide-react"
import { cn } from "@/lib/utils"
import { FOCUS, Section, SectionHeading } from "./parts"

const TIMES = [
  { label: "Every day", name: "Daily orders", sent: "Tue 7 Jan, 09:00" },
  { label: "Every Monday", name: "Weekly sales", sent: "Mon 6 Jan, 09:00" },
  { label: "1st of the month", name: "Monthly close", sent: "Wed 1 Jan, 09:00" },
]
const FORMATS = ["PDF", "Excel", "Both"]

function Choice({ legend, options, value, onChange }: { legend: string; options: string[]; value: number; onChange: (i: number) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">{legend}</legend>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map((option, i) => (
          <button
            key={option}
            type="button"
            aria-pressed={i === value}
            onClick={() => onChange(i)}
            className={cn(
              "h-11 border px-4 text-[15px] transition-colors",
              FOCUS,
              i === value
                ? "border-emerald-700 bg-emerald-50 font-medium text-emerald-900"
                : "border-slate-300 text-slate-700 hover:border-slate-500",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function ScheduledSection() {
  const [time, setTime] = useState(1)
  const [format, setFormat] = useState(0)
  const { name, sent } = TIMES[time]
  const slug = name.replace(" ", "_")

  return (
    <Section id="dispatch">
      <div className="grid gap-12 lg:grid-cols-2 lg:gap-20">
        <div>
          <SectionHeading title="Reports that go out without a reminder">
            Pick the dataset, the time and who gets it. Each person receives their own email, so nobody sees the rest
            of the list.
          </SectionHeading>
          <div className="mt-10 space-y-8">
            <Choice legend="When" options={TIMES.map((t) => t.label)} value={time} onChange={setTime} />
            <Choice legend="Attach as" options={FORMATS} value={format} onChange={setFormat} />
          </div>
        </div>

        <div className="self-center border border-slate-300 bg-slate-50 p-4 sm:p-8" aria-live="polite">
          <div className="bg-white p-6 shadow-[0_12px_32px_-16px_rgba(15,23,42,0.25)] sm:p-8">
            <div className="flex items-baseline justify-between gap-4 text-sm text-slate-600">
              <span>Data Insight</span>
              <span className="shrink-0 tabular-nums">{sent}</span>
            </div>
            <p className="mt-2 text-xl font-semibold tracking-tight text-slate-950">Scheduled report: {name}</p>
            <p className="mt-5 leading-relaxed text-slate-700">
              Your scheduled report <strong className="font-semibold text-slate-950">{name}</strong> is ready.
            </p>
            <ul className="mt-6 space-y-2 border-t border-slate-200 pt-5">
              {format !== 1 && (
                <li className="flex items-center gap-3 text-[15px] text-slate-800">
                  <FileText className="h-5 w-5 text-slate-500" aria-hidden /> {slug}.pdf
                </li>
              )}
              {format !== 0 && (
                <li className="flex items-center gap-3 text-[15px] text-slate-800">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-700" aria-hidden /> {slug}.xlsx
                </li>
              )}
            </ul>
          </div>
        </div>
      </div>
    </Section>
  )
}
