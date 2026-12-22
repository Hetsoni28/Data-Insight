import { Plus } from "lucide-react"
import { cn } from "@/lib/utils"
import { FOCUS, Section, SectionHeading } from "./parts"

const FAQS = [
  { q: "Can the AI make numbers up?", a: "Not in the figures. In reports and Excel workbooks, every number is worked out by code from all rows of your file. The AI only writes the sentences, and a sentence with a number that isn't in those figures is left out. In the Copilot, the database runs the query and you can see it. The wording is still written by AI, so read a report before you send it on." },
  { q: "Does our data go to an AI company?", a: "Partly. To answer a question, the AI provider (Groq or Google Gemini) receives your question, the column names, a few example rows and the result of the query. The whole file is not sent. If some columns must never leave, remove them before you upload." },
  { q: "Which files can we upload?", a: "CSV, TSV, Excel (.xlsx and .xls), JSON and Parquet. Large files are sent in parts and read in the background, so you can keep working." },
  { q: "How do our people get in?", a: "Your admin invites them by email and picks their role. There is no public sign-up." },
  { q: "Can we use our own web address?", a: "Yes. You prove the address is yours by adding one DNS record, and your team signs in there." },
  { q: "Do the Excel workbooks contain formulas?", a: "The workbooks AI Excel builds contain finished values and charts. If you want formulas, the Excel add-in writes them into your own sheet." },
]

export function FaqSection() {
  return (
    <Section id="faq">
      <div className="grid gap-12 lg:grid-cols-[5fr_7fr] lg:gap-20">
        <SectionHeading title="Common questions" />
        <div className="border-t border-slate-300">
          {FAQS.map((faq, i) => (
            <details key={faq.q} open={i === 0} className="group border-b border-slate-300">
              <summary className={cn("flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-lg font-semibold tracking-tight text-slate-950 hover:text-emerald-800 [&::-webkit-details-marker]:hidden", FOCUS)}>
                {faq.q}
                <Plus className="h-5 w-5 shrink-0 text-slate-500 transition-transform duration-200 group-open:rotate-45" aria-hidden />
              </summary>
              <p className="max-w-[65ch] text-pretty pb-6 leading-relaxed text-slate-600">{faq.a}</p>
            </details>
          ))}
        </div>
      </div>
    </Section>
  )
}
