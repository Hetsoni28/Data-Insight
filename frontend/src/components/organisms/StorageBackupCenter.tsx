"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertCircle, Clock, Download, HardDrive, Loader2, PlayCircle, RotateCcw, ShieldCheck, Trash2,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import api from "@/lib/api"
import { downloadBlob } from "@/lib/download"
import { isBackupRunning } from "@/lib/storageService"

export interface Backup {
  id: string
  name: string
  status: string
  size_bytes: number
  is_automated: boolean
  created_at: string | null
  tenant_id: string | null
  tenant_name: string | null
  error_message: string | null
  details: { files?: number; missing_files?: number; rows?: Record<string, number>; last_restored_at?: string } | null
  can_restore: boolean
}

interface StorageBackupCenterProps {
  backups?: Backup[]
  retentionDays?: number
}

const STATUS = {
  completed: { icon: ShieldCheck, iconClass: "text-emerald-500", badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-400" },
  failed: { icon: AlertCircle, iconClass: "text-red-500", badge: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-400" },
  in_progress: { icon: PlayCircle, iconClass: "text-emerald-500 animate-pulse", badge: "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-400" },
  restoring: { icon: RotateCcw, iconClass: "text-teal-500 animate-pulse", badge: "bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-400" },
}
const WAITING = { icon: Clock, iconClass: "text-amber-500", badge: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-400" }

function formatBytes(bytes: number) {
  if (!bytes) return "0 B"
  const sizes = ["B", "KB", "MB", "GB", "TB"]
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1)
  return `${parseFloat((bytes / 1024 ** i).toFixed(2))} ${sizes[i]}`
}

function errorText(err: unknown, fallback: string) {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === "string" ? detail : fallback
}

export function StorageBackupCenter({ backups = [], retentionDays }: StorageBackupCenterProps) {
  const [tenantId, setTenantId] = useState("")
  // The backup and action that wait for a second click
  const [confirming, setConfirming] = useState<{ id: string; action: "restore" | "delete" } | null>(null)
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["owner-storage"] })

  const { data: tenants = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["backup-tenants"],
    queryFn: async () => (await api.get("/admin/tenants", { params: { limit: 200 } })).data.data,
  })

  const create = useMutation({
    mutationFn: () => api.post("/owner/storage/backups", { tenant_id: tenantId }),
    onSuccess: () => toast.success("The backup has started."),
    onError: (err) => toast.error(errorText(err, "The backup could not be started.")),
    onSettled: refresh,
  })

  const restore = useMutation({
    mutationFn: (id: string) => api.post(`/owner/storage/backups/${id}/restore`),
    onSuccess: () => toast.success("Restoring has started. The current data is backed up first."),
    onError: (err) => toast.error(errorText(err, "Restoring could not be started.")),
    onSettled: () => { setConfirming(null); refresh() },
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/owner/storage/backups/${id}`),
    onSuccess: () => toast.success("The backup was deleted."),
    onError: (err) => toast.error(errorText(err, "The backup could not be deleted.")),
    onSettled: () => { setConfirming(null); refresh() },
  })

  const download = useMutation({
    mutationFn: async (backup: Backup) => {
      const res = await api.get(`/owner/storage/backups/${backup.id}/download`, { responseType: "blob", timeout: 0 })
      downloadBlob(res.data, `backup_${backup.tenant_name ?? "organization"}_${backup.created_at?.slice(0, 10) ?? ""}.zip`)
    },
    onError: () => toast.error("The backup could not be downloaded."),
  })

  const isBusy = restore.isPending || remove.isPending

  return (
    <div className="bg-white dark:bg-white/5 border border-slate-200/60 dark:border-white/10 rounded-2xl shadow-sm overflow-hidden flex flex-col h-[480px]">
      <div className="p-6 border-b border-slate-100 dark:border-white/10 space-y-3">
        <div>
          <h3 className="font-semibold text-slate-800 dark:text-white flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-emerald-500" />
            Backup Center
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Every organization is backed up every night at 02:00 UTC
            {retentionDays ? ` and kept for ${retentionDays} days` : ""}.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            aria-label="Organization to back up"
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
            className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-700 dark:text-slate-200"
          >
            <option value="">Choose an organization</option>
            {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
          </select>
          <Button
            onClick={() => create.mutate()}
            disabled={!tenantId || create.isPending}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Back up now"}
          </Button>
        </div>
      </div>

      <div className="overflow-y-auto p-4 flex-1 space-y-3 custom-scrollbar">
        {backups.map((backup) => {
          const look = STATUS[backup.status as keyof typeof STATUS] ?? WAITING
          const Icon = look.icon
          const rows = Object.values(backup.details?.rows ?? {}).reduce((sum, count) => sum + count, 0)
          const asking = confirming?.id === backup.id ? confirming.action : null
          return (
            <div key={backup.id} className="p-4 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/10 space-y-3">
              <div className="flex justify-between items-start gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <Icon className={`h-4 w-4 mt-1 shrink-0 ${look.iconClass}`} />
                  <div className="min-w-0">
                    <h4 className="font-medium text-slate-800 dark:text-white truncate">{backup.tenant_name ?? "Platform"}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{backup.name}</p>
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded text-xs font-medium uppercase tracking-wider whitespace-nowrap ${look.badge}`}>
                  {backup.status.replace("_", " ")}
                </span>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                {backup.created_at ? new Date(backup.created_at).toLocaleString() : ""}
                {backup.status === "completed" && ` · ${formatBytes(backup.size_bytes)}`}
                {backup.details?.files !== undefined && ` · ${backup.details.files} files, ${rows} records`}
              </p>
              {!!backup.details?.missing_files && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {backup.details.missing_files} files did not exist any more when this backup was made.
                </p>
              )}
              {backup.details?.last_restored_at && (
                <p className="text-xs text-teal-600 dark:text-teal-400">
                  Restored on {new Date(backup.details.last_restored_at).toLocaleString()}
                </p>
              )}
              {backup.error_message && <p className="text-xs text-red-600 dark:text-red-400 break-words">{backup.error_message}</p>}

              {asking ? (
                <div className="space-y-2">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {asking === "restore"
                      ? `Everything in this backup replaces the current version in ${backup.tenant_name}. Newer items stay. The current data is backed up first.`
                      : "Delete this backup forever?"}
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="rounded-xl text-xs" onClick={() => setConfirming(null)}>Cancel</Button>
                    <Button
                      size="sm"
                      disabled={isBusy}
                      className="rounded-xl text-xs bg-rose-500 hover:bg-rose-400 text-white"
                      onClick={() => (asking === "restore" ? restore : remove).mutate(backup.id)}
                    >
                      {asking === "restore" ? "Restore" : "Delete"}
                    </Button>
                  </div>
                </div>
              ) : (
                !isBackupRunning(backup) && (
                  <div className="flex gap-4 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {backup.can_restore && (
                      <>
                        <button className="flex items-center gap-1 hover:text-emerald-600" onClick={() => setConfirming({ id: backup.id, action: "restore" })}>
                          <RotateCcw className="h-3.5 w-3.5" /> Restore
                        </button>
                        <button className="flex items-center gap-1 hover:text-emerald-600" disabled={download.isPending} onClick={() => download.mutate(backup)}>
                          {download.isPending && download.variables?.id === backup.id
                            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            : <Download className="h-3.5 w-3.5" />} Download
                        </button>
                      </>
                    )}
                    <button className="flex items-center gap-1 hover:text-rose-600" onClick={() => setConfirming({ id: backup.id, action: "delete" })}>
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </div>
                )
              )}
            </div>
          )
        })}
        {backups.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-slate-400">
            <HardDrive className="h-8 w-8 mb-2 opacity-50" />
            <p>No backups yet.</p>
          </div>
        )}
      </div>
    </div>
  )
}
