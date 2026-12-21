"use client"

import type { FullProfile } from "@/lib/profile.service"
import { useOwnerData } from "@/components/owner/data"
import { ChangePassword } from "@/components/owner/profile/ChangePassword"
import { MySessions } from "@/components/owner/profile/MySessions"
import { ProfileForm } from "@/components/owner/profile/ProfileForm"
import { TwoStep } from "@/components/owner/profile/TwoStep"
import { Loading, OwnerPage, Panel, Problem } from "@/components/owner/ui"

export default function ProfilePage() {
  const { data, error, refetch } = useOwnerData<FullProfile>("/profile/me")
  return (
    <OwnerPage title="Your profile" description="Your own details and how you sign in.">
      {data ? (
        <>
          <ProfileForm data={data} />
          <div className="grid gap-6 lg:grid-cols-2">
            <TwoStep enabled={!!data.user.mfa_enabled} />
            <ChangePassword />
          </div>
          <MySessions />
        </>
      ) : <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={8} />}</Panel>}
    </OwnerPage>
  )
}
