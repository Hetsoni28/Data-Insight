import { Lock, Unlock } from "lucide-react"

interface StorageSecurityCenterProps {
  security?: { public_files: number; private_files: number }
}

export function StorageSecurityCenter({ security }: StorageSecurityCenterProps) {
  const rows = [
    { label: "Private files", detail: "People have to sign in to open them", count: security?.private_files, icon: Lock, color: "text-emerald-600 dark:text-emerald-400" },
    { label: "Public files", detail: "Anyone with the link can open them", count: security?.public_files, icon: Unlock, color: "text-amber-600 dark:text-amber-400" },
  ]

  return (
    <div className="bg-white dark:bg-white/5 border border-slate-200/60 dark:border-white/10 rounded-2xl shadow-sm overflow-hidden">
      <h3 className="p-6 border-b border-slate-100 dark:border-white/10 font-semibold text-slate-800 dark:text-white">
        Who can open files
      </h3>
      <ul className="divide-y divide-slate-100 dark:divide-white/10">
        {rows.map(({ label, detail, count, icon: Icon, color }) => (
          <li key={label} className="flex items-center gap-3 p-6">
            <Icon className={`h-4 w-4 shrink-0 ${color}`} aria-hidden />
            <div className="flex-1">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{detail}</p>
            </div>
            <span className="text-2xl font-bold tabular-nums text-slate-800 dark:text-white">
              {count === undefined ? "–" : count.toLocaleString()}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
