"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Shield, Server, Database, CheckCircle2, AlertTriangle, Loader2, Eye, EyeOff,
  Lock, Unlock, Info,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import api from "@/lib/api"
import { toast } from "sonner"

// ── Status Badge ──────────────────────────────────────────────────────────────
function ProvisioningBadge({ status }: { status: string }) {
  const config: Record<string, { label: string; className: string; icon: any }> = {
    none:         { label: "Shared",  className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",        icon: Database },
    pending:      { label: "Ready to move",           className: "bg-amber-100 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",     icon: Database },
    migrating:    { label: "Moving data...",   className: "bg-teal-100 text-teal-700 dark:bg-teal-500/10 dark:text-teal-400",            icon: Loader2 },
    ready:        { label: "Dedicated — Ready", className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400", icon: CheckCircle2 },
    failed:       { label: "Failed",            className: "bg-rose-100 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",         icon: AlertTriangle },
  }
  const c = config[status] ?? config.none
  const Icon = c.icon
  return (
    <Badge className={`text-[10px] font-bold uppercase flex items-center gap-1 px-2.5 py-1 ${c.className}`}>
      <Icon className={`h-3 w-3 ${status === "migrating" ? "animate-spin" : ""}`} />
      {c.label}
    </Badge>
  )
}

// ── Security Info Card ────────────────────────────────────────────────────────
function SecurityNote() {
  return (
    <div className="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/5 border border-emerald-200 dark:border-emerald-500/20">
      <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
      <div className="space-y-1">
        <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">How the address is kept safe</p>
        <ul className="text-[11px] text-emerald-700 dark:text-emerald-400 space-y-0.5">
          <li>• Connection validated before anything is saved</li>
          <li>• The address is stored encrypted, never in plain text</li>
          <li>• It is never sent back to the browser, only the status</li>
          <li>• Every action is written to the billing activity</li>
        </ul>
      </div>
    </div>
  )
}

// ── Main Component ────────────────────────────────────────────────────────────
interface Props {
  tenantId: string
  tenantName: string
  isOpen: boolean
  onClose: () => void
}

export function TenantProvisioningModal({ tenantId, tenantName, isOpen, onClose }: Props) {
  const [dbUrl, setDbUrl] = useState("")
  const [showUrl, setShowUrl] = useState(false)
  const [confirmDeprovision, setConfirmDeprovision] = useState(false)
  const [confirmMove, setConfirmMove] = useState(false)
  const queryClient = useQueryClient()

  // ── Fetch current provisioning status ─────────────────────────────────────
  const { data: status, isLoading: isStatusLoading } = useQuery({
    queryKey: ["provisioning-status", tenantId],
    queryFn: async () => {
      const res = await api.get(`/owner/billing/${tenantId}/provisioning-status`)
      return res.data
    },
    enabled: isOpen && !!tenantId,
    refetchInterval: (query) => {
      const data = query?.state?.data as any
      return data?.provisioning_status === "migrating" ? 3000 : false
    },
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["provisioning-status", tenantId] })
    queryClient.invalidateQueries({ queryKey: ["owner-subscriptions-list"] })
    queryClient.invalidateQueries({ queryKey: ["owner-billing-activity"] })
  }

  // ── Start or cancel the move ───────────────────────────────────────────────
  const moveMutation = useMutation({
    mutationFn: async (action: "start" | "cancel") => {
      const res = await api.post(`/owner/billing/${tenantId}/provision/${action}`)
      return res.data
    },
    onSuccess: (data: { message: string }) => {
      toast.success(data.message)
      setConfirmMove(false)
      refresh()
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "This did not work. Please try again.")
      refresh()
    },
  })

  // ── Provision mutation ─────────────────────────────────────────────────────
  const provisionMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/owner/billing/${tenantId}/provision`, {
        db_url: dbUrl,
      })
      return res.data
    },
    onSuccess: () => {
      toast.success(`Connection for ${tenantName} saved. You can start the move now.`)
      setDbUrl(""); setShowUrl(false)
      refresh()
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail
      toast.error(typeof detail === "string" ? detail : "The connection could not be saved. Please check the address.")
    },
  })

  // ── Deprovision mutation ───────────────────────────────────────────────────
  const deprovisionMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/owner/billing/${tenantId}/deprovision`)
      return res.data
    },
    onSuccess: (data: { message: string }) => {
      toast.success(data.message)
      setConfirmDeprovision(false)
      refresh()
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Failed to deprovision.")
    },
  })

  const handleProvision = (e: React.FormEvent) => {
    e.preventDefault()
    if (!dbUrl.trim()) { toast.error("Database URL is required."); return }
    provisionMutation.mutate()
  }

  const isProvisioned = status?.db_connection_type === "dedicated"
  const isMoving = status?.provisioning_status === "migrating"
  const isBusy = provisionMutation.isPending || deprovisionMutation.isPending || moveMutation.isPending

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg bg-white dark:bg-card border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-slate-900 dark:text-white font-bold">
            <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/20 text-emerald-600 dark:text-emerald-400">
              <Server className="h-4 w-4" />
            </div>
            Dedicated Database Provisioning
          </DialogTitle>
          <DialogDescription className="text-slate-500 text-sm">
            Keep the datasets, reports and dashboards of{" "}
            <span className="font-semibold text-slate-700 dark:text-slate-300">{tenantName}</span>{" "}
            in their own PostgreSQL database. Accounts, billing and files stay where they are.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 mt-1">
          {/* Current Status */}
          <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10">
            <div className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 text-slate-400" />
              <div>
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Isolation Mode</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {isStatusLoading ? "Loading..." : (
                    isProvisioned ? "Dedicated database — full isolation" : "Shared database — row-level isolation"
                  )}
                </p>
              </div>
            </div>
            {isStatusLoading
              ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
              : <ProvisioningBadge status={status?.provisioning_status ?? "none"} />
            }
          </div>

          {status?.provisioning_error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/5 border border-rose-200 dark:border-rose-500/20 text-xs text-rose-700 dark:text-rose-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <p><span className="font-semibold">The last move did not work. No data was lost.</span> {status.provisioning_error}</p>
            </div>
          )}

          {isMoving && (
            <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-500/5 border border-teal-200 dark:border-teal-500/20 space-y-2 text-xs text-teal-800 dark:text-teal-300">
              <p>
                The data is being copied. Members of {tenantName} see a &quot;please try again in a few
                minutes&quot; message on their data pages until this is finished. You can close this window.
              </p>
              <button
                onClick={() => moveMutation.mutate("cancel")}
                disabled={isBusy}
                className="underline hover:no-underline"
              >
                It hangs? Cancel the move
              </button>
            </div>
          )}

          {/* Start the move (when a connection is saved) */}
          {!isProvisioned && !isMoving && status?.has_dedicated_db && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/5 border border-emerald-200 dark:border-emerald-500/20 space-y-3">
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                {confirmMove
                  ? `A backup is made first. ${tenantName} cannot work with its data until the move is finished. Start now?`
                  : "A connection is saved. The data is still in the shared database."}
              </p>
              <div className="flex gap-2">
                {confirmMove && (
                  <Button size="sm" variant="outline" onClick={() => setConfirmMove(false)} className="rounded-xl text-xs flex-1 border-slate-200 dark:border-white/10">
                    Cancel
                  </Button>
                )}
                <Button
                  size="sm"
                  disabled={isBusy}
                  onClick={() => (confirmMove ? moveMutation.mutate("start") : setConfirmMove(true))}
                  className="rounded-xl text-xs flex-1 bg-emerald-500 hover:bg-emerald-400 text-white"
                >
                  {moveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Move the data"}
                </Button>
              </div>
            </div>
          )}

          {/* Security Note */}
          <SecurityNote />

          {/* Provision Form (only when not yet provisioned or failed) */}
          {!isProvisioned && !isMoving && !isStatusLoading && (
            <form onSubmit={handleProvision} className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Database URL <span className="text-rose-500">*</span>
                </Label>
                <div className="relative">
                  <Input
                    type={showUrl ? "text" : "password"}
                    placeholder="postgresql://user:pass@host:5432/dbname"
                    value={dbUrl}
                    onChange={(e) => setDbUrl(e.target.value)}
                    disabled={isBusy}
                    required
                    className="rounded-xl pr-10 font-mono text-xs border-slate-200 dark:border-white/10 focus-visible:ring-emerald-500/50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowUrl(!showUrl)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                    tabIndex={-1}
                  >
                    {showUrl ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Info className="h-3 w-3" />
                  Please use a new, empty database. The connection is tested first.
                </p>
              </div>

              <Button
                type="submit"
                disabled={isBusy || !dbUrl.trim()}
                className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white font-bold shadow-md shadow-emerald-500/20 h-11"
              >
                {provisionMutation.isPending
                  ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Testing the connection...</>
                  : <><Shield className="h-4 w-4 mr-2" />{status?.has_dedicated_db ? "Replace the connection" : "Save the connection"}</>
                }
              </Button>
            </form>
          )}

          {/* Deprovision (when a connection is saved) */}
          {!isMoving && status?.has_dedicated_db && (
            <div className="pt-2 border-t border-slate-100 dark:border-white/10">
              {!confirmDeprovision ? (
                <button
                  onClick={() => setConfirmDeprovision(true)}
                  className="text-xs text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 flex items-center gap-1.5 transition-colors"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  {isProvisioned ? "Move back to the shared database" : "Remove the saved connection"}
                </button>
              ) : (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/5 border border-rose-200 dark:border-rose-500/20 space-y-3">
                  <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                    {isProvisioned
                      ? "The data is copied back to the shared database. The copy in the dedicated database is not deleted."
                      : "The saved connection is removed. No data is changed."}
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline"
                      onClick={() => setConfirmDeprovision(false)}
                      className="rounded-xl text-xs flex-1 border-slate-200 dark:border-white/10">
                      Cancel
                    </Button>
                    <Button size="sm"
                      onClick={() => deprovisionMutation.mutate()}
                      disabled={deprovisionMutation.isPending}
                      className="rounded-xl text-xs flex-1 bg-rose-500 hover:bg-rose-400 text-white">
                      {deprovisionMutation.isPending
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : "Confirm"
                      }
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
