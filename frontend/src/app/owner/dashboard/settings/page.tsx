"use client"

import type { Tenant } from "@/lib/tenant.service"
import { useOwnerData } from "@/components/owner/data"
import { OrganizationForm, OrganizationPlan } from "@/components/owner/settings/OrganizationForm"
import { Loading, OwnerPage, Panel, Problem } from "@/components/owner/ui"

export default function SettingsPage() {
  const { data, error, refetch } = useOwnerData<Tenant>("/tenants/me")
  return (
    <OwnerPage title="Settings" description="The organization your own account belongs to.">
      {data ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <OrganizationForm key={data.id} organization={data} />
          <OrganizationPlan organization={data} />
        </div>
      ) : <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>}
    </OwnerPage>
  )
}
