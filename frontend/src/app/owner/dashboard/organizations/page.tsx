"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { TimeChart } from "@/components/owner/charts"
import { useOwnerData } from "@/components/owner/data"
import { change, money, number } from "@/components/owner/format"
import { CreateOrganizationDialog } from "@/components/owner/organizations/dialogs"
import { OrganizationsTable } from "@/components/owner/organizations/OrganizationsTable"
import type { Overview } from "@/components/owner/types"
import { OwnerPage, Panel, PrimaryButton, RefreshButton, StatStrip } from "@/components/owner/ui"

const PATH = "/owner/dashboard/organizations"

export default function OrganizationsPage() {
  const router = useRouter()
  const creating = useSearchParams().get("action") === "new" // other pages link to this
  const open = () => router.replace(`${PATH}?action=new`, { scroll: false })
  const overview = useOwnerData<Overview>("/owner/analytics/overview")
  const growth = useOwnerData<{ data: { month: string; new_organizations: number }[] }>("/owner/analytics/growth", { months: 12 })
  const o = overview.data

  return (
    <OwnerPage
      title="Organizations"
      description="Your customers. Open one to see its use, change its plan or suspend it."
      actions={<><RefreshButton /><PrimaryButton onClick={open}>New organization</PrimaryButton></>}
    >
      <StatStrip
        loading={!o} error={!o && overview.error} onRetry={overview.refetch}
        stats={[
          { label: "Active", value: number(o?.organizations.active), note: o && `of ${number(o.organizations.total)} in total` },
          { label: "Suspended", value: number(o?.organizations.suspended), tone: o?.organizations.suspended ? "warn" : undefined },
          { label: "New in 30 days", value: number(o?.organizations.new_30d), note: change(o?.organizations.change) },
          { label: "Paying", value: number(o?.revenue.paying), note: o && `${money(o.revenue.mrr)} a month` },
        ]}
      />
      <OrganizationsTable onCreate={open} />
      <Panel title="New organizations per month">
        <TimeChart
          label="New organizations per month" x="month" kind="bar" height={200} data={growth.data?.data} error={growth.error} onRetry={growth.refetch}
          series={[{ key: "new_organizations", name: "New" }]} empty="No organizations were created in the last 12 months."
        />
      </Panel>
      {creating && <CreateOrganizationDialog onClose={() => router.replace(PATH, { scroll: false })} />}
    </OwnerPage>
  )
}
