"use client"

import { useState } from "react"
import { useOwnerData } from "@/components/owner/data"
import { DatabaseDialog } from "@/components/owner/organizations/DatabaseDialog"
import { ago, bytes, compact, date, isUnlimited, money, number, plan, plural, words } from "@/components/owner/format"
import { EditOrganizationDialog, SuspendDialog } from "@/components/owner/organizations/dialogs"
import type { Tenant } from "@/components/owner/types"
import { Details, Drawer, DrawerSection, Loading, Meter, PrimaryButton, Problem, QuietButton, Status } from "@/components/owner/ui"

export function OrganizationDrawer({ organization: o, onClose }: { organization: Tenant; onClose: () => void }) {
  const [dialog, setDialog] = useState<"edit" | "suspend" | "database" | null>(null)
  const activity = useOwnerData<{ data: { id: string; action: string; user: string | null; status: string; created_at: string }[] }>(
    `/admin/tenants/${o.id}/activity`, { limit: 10 },
  )
  const close = () => setDialog(null)
  const usage = [
    { label: "People", used: o.users_count, limit: o.max_users, unlimited: isUnlimited(o.max_users, "users"), format: number },
    { label: "Storage", used: o.storage_bytes, limit: o.storage_limit, unlimited: isUnlimited(o.storage_limit / 1024 ** 3, "storage"), format: bytes },
    { label: "AI tokens this month", used: o.ai_tokens_this_month, limit: o.ai_token_limit, unlimited: isUnlimited(o.ai_token_limit, "tokens"), format: compact },
  ]

  return (
    <>
      <Drawer
        open onClose={onClose} title={o.name} description={<Status tone={o.is_active ? "good" : "warn"}>{o.is_active ? "Active" : "Suspended"}</Status>}
        footer={<>
          <PrimaryButton onClick={() => setDialog("edit")}>Edit</PrimaryButton>
          <QuietButton onClick={() => setDialog("database")}>Own database</QuietButton>
          <QuietButton onClick={() => setDialog("suspend")} className={o.is_active ? "text-red-700 dark:text-red-400" : undefined}>
            {o.is_active ? "Suspend" : "Reactivate"}
          </QuietButton>
        </>}
      >
        {!o.is_active && o.suspension_reason && <p className="text-sm text-foreground">Why it is suspended: {o.suspension_reason}</p>}
        <DrawerSection title="Use of the plan">
          <ul className="space-y-4 text-sm">
            {usage.map(({ label, used, limit, unlimited, format }) => (
              <li key={label} className="space-y-1.5">
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="tabular-nums">{format(used)} {unlimited ? "used, no limit" : `of ${format(limit)}`}</span>
                </div>
                {!unlimited && limit > 0 && <Meter percent={(used / limit) * 100} label={label} />}
              </li>
            ))}
          </ul>
        </DrawerSection>
        <DrawerSection title="Details">
          <Details items={[
            ["Plan", plan(o.plan)],
            ["Monthly revenue", money(o.mrr)],
            ["Paid until", date(o.current_period_end)],
            ["Industry", o.industry],
            ["Datasets", number(o.datasets_count)],
            ["AI requests", number(o.ai_requests)],
            ["Two-step sign-in", o.users_count ? `${number(o.two_step_users)} of ${plural(o.users_count, "person", "people")}` : null],
            ["Database", o.db_connection_type === "dedicated" ? "Their own database" : "Shared database"],
            ["Last sign-in", ago(o.last_login)],
            ["Customer since", date(o.created_at)],
          ]} />
        </DrawerSection>
        <DrawerSection title="Latest activity">
          {activity.data ? activity.data.data.length ? (
            <ul className="divide-y divide-border text-sm">
              {activity.data.data.map((event) => (
                <li key={event.id} className="flex justify-between gap-4 py-2">
                  <span className="min-w-0">
                    <span className="block text-foreground">{words(event.action)}{event.status === "failure" && " (failed)"}</span>
                    <span className="block text-muted-foreground">{event.user ?? "System"}</span>
                  </span>
                  <span className="shrink-0 text-muted-foreground">{ago(event.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Nothing has happened here yet.</p>
            : activity.error ? <Problem error={activity.error} onRetry={activity.refetch} /> : <Loading />}
        </DrawerSection>
      </Drawer>
      {dialog === "edit" && <EditOrganizationDialog organization={o} onClose={close} />}
      {dialog === "suspend" && <SuspendDialog organization={o} onClose={close} />}
      {dialog === "database" && <DatabaseDialog organization={o} onClose={close} />}
    </>
  )
}
