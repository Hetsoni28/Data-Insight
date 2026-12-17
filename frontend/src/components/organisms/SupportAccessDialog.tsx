"use client"

import { useState } from "react"
import { LifeBuoy, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { startSupportAccess } from "@/lib/supportAccess"

export interface SupportTarget {
  id: string
  tenant_id: string
  email: string
  full_name?: string | null
}

/** Whether the platform owner may use this account for support. */
export function canSupport(user: { tenant_id?: string | null; is_active?: boolean; is_owner?: boolean; is_superuser?: boolean; role?: string }) {
  return !!user.tenant_id && user.is_active !== false && !user.is_owner && !user.is_superuser && user.role !== "owner"
}

/** Asks why, then signs the platform owner in as this user for one hour. */
export function SupportAccessDialog({ user, onClose }: { user: SupportTarget | null; onClose: () => void }) {
  const [reason, setReason] = useState("")
  const [starting, setStarting] = useState(false)
  const valid = reason.trim().length >= 5

  const start = async () => {
    if (!user || !valid) return
    setStarting(true)
    try {
      await startSupportAccess(user.tenant_id, user.id, reason.trim())
      // The page changes to the user's dashboard
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || "Support access could not be started.")
      setStarting(false)
    }
  }

  const close = () => {
    if (starting) return
    setReason("")
    onClose()
  }

  return (
    <Dialog open={!!user} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-emerald-600" /> Sign in as {user?.full_name || user?.email}
          </DialogTitle>
          <DialogDescription>
            You see the site as this user for up to one hour, to help them. You cannot change
            their password, sign-in or account settings. The user is notified and everything is logged.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label htmlFor="support-reason" className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Reason
          </label>
          <textarea
            id="support-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="e.g. Ticket 1042: their charts do not load"
            className="w-full rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
          <p className="text-xs text-slate-500">The user sees this reason in their notification.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={starting}>Cancel</Button>
          <Button onClick={start} disabled={!valid || starting} className="bg-emerald-600 hover:bg-emerald-700 text-white">
            {starting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Sign in as user
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
