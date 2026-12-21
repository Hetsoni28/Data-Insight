"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction } from "@/components/owner/data"
import { ago, date, role } from "@/components/owner/format"
import { Details, Drawer, DrawerSection, PrimaryButton, QuietButton, Status } from "@/components/owner/ui"
import { Person } from "./person"
import { RoleDialog, BlockDialog, SupportDialog } from "./PersonDialogs"

export function PersonDrawer({ person: u, onClose }: { person: Person; onClose: () => void }) {
  const [dialog, setDialog] = useState<"role" | "block" | "support" | null>(null)
  const close = () => setDialog(null)
  const reset = useOwnerAction(() => api.post("/auth/forgot-password", { email: u.email }), { done: `If email is set up, ${u.email} gets a link to set a new password.` })

  return (
    <>
      <Drawer
        open onClose={onClose} title={u.full_name || u.email} description={u.email}
        footer={!u.is_owner && <>
          {u.is_active && u.tenant_id && <PrimaryButton onClick={() => setDialog("support")}>Sign in as this person</PrimaryButton>}
          <QuietButton onClick={() => setDialog("role")}>Change role</QuietButton>
          <QuietButton onClick={() => reset.mutate()} disabled={reset.isPending || !u.is_active}>Send password link</QuietButton>
          <QuietButton onClick={() => setDialog("block")} className={u.is_active ? "text-red-700 dark:text-red-400" : undefined}>{u.is_active ? "Block" : "Unblock"}</QuietButton>
        </>}
      >
        <DrawerSection title="Account">
          <Details items={[
            ["State", <Status key="state" tone={u.is_active ? "good" : "warn"}>{u.is_active ? "Active" : "Blocked"}</Status>],
            ["Organization", u.tenant_name],
            ["Role", role(u.role)],
            ["Two-step sign-in", u.mfa_enabled ? "On" : "Off"],
            ["Last active", ago(u.last_active_at)],
            ["Joined", date(u.created_at)],
          ]} />
        </DrawerSection>
        {u.is_owner && <p className="text-sm text-muted-foreground">Platform owner accounts cannot be changed here.</p>}
      </Drawer>
      {dialog === "role" && <RoleDialog person={u} onClose={close} />}
      {dialog === "block" && <BlockDialog person={u} onClose={close} />}
      {dialog === "support" && <SupportDialog person={u} onClose={close} />}
    </>
  )
}
