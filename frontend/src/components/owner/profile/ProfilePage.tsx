"use client"

import type { FullProfile } from "@/lib/profile.service"
import { useHome } from "../access"
import { useOwnerData } from "../data"
import { Loading, OwnerPage, Panel, Problem } from "../ui"
import { ChangePassword } from "./ChangePassword"
import { MyApiKeys } from "./MyApiKeys"
import { MySessions } from "./MySessions"
import { ProfileForm } from "./ProfileForm"
import { SignInHistory } from "./SignInHistory"
import { TwoStep } from "./TwoStep"
import { YourData } from "./YourData"

/** The person's own details and how they sign in. The same page for every role. */
export function ProfilePage() {
  const { data, error, refetch } = useOwnerData<FullProfile>("/profile/me")
  // The platform owner has no admin above them to ask for a deletion
  const member = useHome() !== "/owner/dashboard"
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
          <SignInHistory />
          {member && <MyApiKeys />}
          {member && <YourData />}
        </>
      ) : <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={8} />}</Panel>}
    </OwnerPage>
  )
}
