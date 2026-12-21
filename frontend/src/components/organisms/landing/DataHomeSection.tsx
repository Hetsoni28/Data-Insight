import { cn } from "@/lib/utils"
import { Section, SectionHeading } from "./parts"

function Database({ title, rows, className }: { title: string; rows: { label: string; mine?: boolean }[]; className?: string }) {
  return (
    <div className={cn("border border-slate-400 bg-white", className)}>
      <p className="border-b border-slate-400 bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800">{title}</p>
      {rows.map((row) => (
        <p
          key={row.label}
          className={cn(
            "border-b border-slate-200 px-4 py-2.5 text-[15px] last:border-0",
            row.mine ? "bg-emerald-700 font-medium text-white" : "text-slate-600",
          )}
        >
          {row.label}
        </p>
      ))}
    </div>
  )
}

export function DataHomeSection() {
  return (
    <Section id="architecture" tone="tint">
      <SectionHeading title="Share a database, or have one to yourself">
        Start on the shared database and move to your own when your security team asks for it. You can move back, too.
      </SectionHeading>

      <div className="mt-14 grid gap-14 lg:grid-cols-2 lg:gap-20">
        <div className="flex flex-col">
          <Database
            title="Shared database"
            rows={[{ label: "Another company" }, { label: "Your company", mine: true }, { label: "Another company" }]}
            className="max-w-sm"
          />
          <h3 className="mt-8 text-xl font-semibold tracking-tight text-slate-950">Shared, and kept apart</h3>
          <p className="mt-3 max-w-[56ch] text-pretty leading-relaxed text-slate-600">
            Every row belongs to one company, and every query is limited to that company. Files, notifications and
            backups are separated the same way.
          </p>
        </div>
        <div className="flex flex-col">
          <div className="grid max-w-lg gap-4 sm:grid-cols-2">
            <Database title="Your own database" rows={[{ label: "Datasets", mine: true }, { label: "Dashboards", mine: true }, { label: "Reports", mine: true }]} />
            <Database title="Shared database" rows={[{ label: "Accounts" }, { label: "Billing" }, { label: "Audit log" }]} />
          </div>
          <h3 className="mt-8 text-xl font-semibold tracking-tight text-slate-950">Your own PostgreSQL</h3>
          <p className="mt-3 max-w-[56ch] text-pretty leading-relaxed text-slate-600">
            Your content moves out. We back it up, copy it, and count the rows on both sides before switching over.
            Accounts, billing and the audit log stay in the shared database.
          </p>
        </div>
      </div>
    </Section>
  )
}
