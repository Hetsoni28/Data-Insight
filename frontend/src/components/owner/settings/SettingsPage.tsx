"use client"

import type { Tenant } from "@/lib/tenant.service"
import { useHome } from "../access"
import { useOwnerData } from "../data"
import { Loading, OwnerPage, Panel, Problem } from "../ui"
import { Branding } from "./Branding"
import { OrganizationForm, OrganizationPlan } from "./OrganizationForm"
import { OwnDomain } from "./OwnDomain"

/** The organization the person's account belongs to. An organization admin also sets its look and domain. */
export function SettingsPage() {
  const { data, error, refetch } = useOwnerData<Tenant>("/tenants/me")
  const admin = useHome() === "/organization-admin/dashboard"
  return (
    <OwnerPage title="Settings" description={admin ? "Your organization's details, look and address." : "The organization your own account belongs to."}>
      {data ? (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <OrganizationForm key={data.id} organization={data} />
            <OrganizationPlan organization={data} />
          </div>
          {admin && (
            <div className="grid gap-6 lg:grid-cols-2">
              <Branding key={`b-${data.id}`} organization={data} />
              <OwnDomain key={`d-${data.id}`} organization={data} />
            </div>
          )}
        </>
      ) : <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>}
    </OwnerPage>
  )
}
