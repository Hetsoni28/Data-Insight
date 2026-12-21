"use client"

import { useState } from "react"
import { Check } from "lucide-react"
import { BookDemoModal } from "@/components/organisms/BookDemoModal"
import { cn } from "@/lib/utils"
import { FOCUS, Section, SectionHeading } from "./parts"

const INCLUDED = [
  "Datasets, dashboards and reports",
  "AI Copilot and AI Excel workbooks",
  "Excel add-in",
  "Scheduled reports by email",
  "Your own web address",
  "Your own database on request",
  "Nightly backups",
]

export function PricingSection() {
  const [yearly, setYearly] = useState(true)
  const [talking, setTalking] = useState(false)

  return (
    <Section id="pricing" tone="tint">
      <SectionHeading title="One price for the whole company">
        Not per user. Pay monthly, or pay for the year and save $30,000.
      </SectionHeading>

      <div className="mt-12 grid border border-slate-300 bg-white lg:grid-cols-[7fr_5fr]">
        <div className="p-7 sm:p-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h3 className="text-xl font-semibold tracking-tight text-slate-950">Company license</h3>
            <div role="group" aria-label="Payment" className="inline-flex border border-slate-300 p-0.5">
              {[{ label: "Monthly", value: false }, { label: "Yearly", value: true }].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={yearly === option.value}
                  onClick={() => setYearly(option.value)}
                  className={cn(
                    "h-9 px-4 text-sm font-medium transition-colors",
                    FOCUS,
                    yearly === option.value ? "bg-[#0b3d2b] text-white" : "text-slate-600 hover:text-slate-950",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-8 flex items-baseline gap-2" aria-live="polite">
            <span className="text-5xl font-semibold tabular-nums tracking-[-0.03em] text-slate-950 sm:text-6xl">
              {yearly ? "$12,500" : "$15,000"}
            </span>
            <span className="text-slate-600">a month</span>
          </p>
          <p className="mt-2 text-slate-600">{yearly ? "$150,000 billed once a year" : "Billed every month"}</p>

          <ul className="mt-8 grid gap-x-8 gap-y-3 border-t border-slate-200 pt-8 sm:grid-cols-2">
            {INCLUDED.map((item) => (
              <li key={item} className="flex gap-3 text-slate-800">
                <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-700" aria-hidden /> {item}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setTalking(true)}
            className={cn("mt-10 h-12 w-full bg-emerald-700 px-7 font-semibold text-white transition-colors hover:bg-emerald-800 sm:w-auto", FOCUS)}
          >
            Book a demo
          </button>
        </div>

        <div className="flex flex-col border-t border-slate-300 bg-slate-50 p-7 sm:p-10 lg:border-l lg:border-t-0">
          <h3 className="text-xl font-semibold tracking-tight text-slate-950">Group license</h3>
          <p className="mt-4 text-pretty leading-relaxed text-slate-600">
            For holding companies and software firms that want to run Data Insight for several companies at once.
            Each company gets its own team, data and roles.
          </p>
          <p className="mt-4 text-pretty leading-relaxed text-slate-600">
            The price depends on how many companies you bring and how you want to run it.
          </p>
          <button
            type="button"
            onClick={() => setTalking(true)}
            className={cn("mt-8 h-12 w-full border border-slate-400 bg-white px-7 font-semibold text-slate-950 transition-colors hover:border-slate-950 sm:w-auto sm:self-start lg:mt-auto", FOCUS)}
          >
            Talk about a group license
          </button>
        </div>
      </div>
      <BookDemoModal isOpen={talking} onClose={() => setTalking(false)} />
    </Section>
  )
}
