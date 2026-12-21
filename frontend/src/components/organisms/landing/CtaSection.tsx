"use client"

import Link from "next/link"
import { useState } from "react"
import { BookDemoModal } from "@/components/organisms/BookDemoModal"
import { cn } from "@/lib/utils"
import { FOCUS, Section, SectionHeading } from "./parts"

export function CtaSection() {
  const [talking, setTalking] = useState(false)

  return (
    <Section tone="tint">
      <div className="flex flex-col justify-between gap-10 lg:flex-row lg:items-end">
        <SectionHeading title="Bring us your messiest spreadsheet">
          Book a demo and we will go through it with you, from upload to finished report.
        </SectionHeading>
        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => setTalking(true)}
            className={cn("h-12 bg-emerald-700 px-7 font-semibold text-white transition-colors hover:bg-emerald-800", FOCUS)}
          >
            Book a demo
          </button>
          <Link
            href="/register"
            className={cn("inline-flex h-12 items-center justify-center border border-slate-400 px-7 font-semibold text-slate-950 transition-colors hover:border-slate-950", FOCUS)}
          >
            Request access
          </Link>
        </div>
      </div>
      <BookDemoModal isOpen={talking} onClose={() => setTalking(false)} />
    </Section>
  )
}
