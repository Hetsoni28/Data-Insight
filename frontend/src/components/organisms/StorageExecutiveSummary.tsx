import { Building2, HardDrive, ShieldCheck, AlertTriangle } from "lucide-react"

interface StorageExecutiveSummaryProps {
  overview?: { kpis: { total_storage_gb: number; total_files: number; storage_cost_usd: number } }
  organizations?: { id: string; name: string; percent_used: number; max_storage_gb: number }[]
  backups?: { status: string }[]
}

/** Facts worth acting on, all taken from the live storage data. */
export function StorageExecutiveSummary({ overview, organizations = [], backups = [] }: StorageExecutiveSummaryProps) {
  const nearLimit = organizations.filter(org => org.percent_used >= 80)
  const failedBackups = backups.filter(backup => backup.status === "failed").length
  const kpis = overview?.kpis

  const facts = [
    {
      title: "Storage in use",
      icon: HardDrive,
      warning: false,
      text: kpis
        ? `${kpis.total_files.toLocaleString()} files use ${kpis.total_storage_gb} GB, about $${kpis.storage_cost_usd.toFixed(2)} per month.`
        : "No storage data is available.",
    },
    {
      title: "Organizations near their limit",
      icon: nearLimit.length > 0 ? AlertTriangle : Building2,
      warning: nearLimit.length > 0,
      text: nearLimit.length > 0
        ? nearLimit.slice(0, 3).map(org => `${org.name}: ${org.percent_used}% of ${org.max_storage_gb} GB`).join(", ")
        : "No organization uses more than 80% of its storage.",
    },
    {
      title: "Backups",
      icon: failedBackups > 0 || backups.length === 0 ? AlertTriangle : ShieldCheck,
      warning: failedBackups > 0 || backups.length === 0,
      text: backups.length === 0
        ? "No backups yet. They are made every night at 02:00 UTC if the background worker is running."
        : `${backups.length} recorded, ${failedBackups} failed.`,
    },
  ]

  return (
    <div className="bg-gradient-to-br from-emerald-900/10 via-slate-900/5 to-emerald-900/10 dark:from-emerald-900/20 dark:via-slate-900/50 dark:to-emerald-900/20 border border-emerald-500/20 rounded-3xl p-6">
      <h3 className="font-semibold text-slate-800 dark:text-white mb-4">Storage Summary</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {facts.map(fact => (
          <div key={fact.title} className="bg-white/60 dark:bg-white/5 backdrop-blur-md p-4 rounded-2xl border border-slate-200/60 dark:border-white/10">
            <div className={`flex items-center gap-2 mb-2 font-medium text-sm ${fact.warning ? "text-amber-600 dark:text-amber-500" : "text-emerald-600 dark:text-emerald-400"}`}>
              <fact.icon className="h-4 w-4" />
              {fact.title}
            </div>
            <p className="text-sm text-slate-700 dark:text-slate-300">{fact.text}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
