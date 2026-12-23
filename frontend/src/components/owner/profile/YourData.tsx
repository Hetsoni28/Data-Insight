"use client"

import { useState } from "react"
import { TenantProfileService } from "@/lib/tenant-profile.service"
import { useOwnerAction } from "../data"
import { DangerButton, FormDialog, Panel, QuietButton } from "../ui"

/** A copy of what is stored about the person, and asking an admin to delete the account. */
export function YourData() {
  const [asking, setAsking] = useState(false)
  const download = useOwnerAction(() => TenantProfileService.exportPersonalData(), { done: "Your data is downloaded." })
  const ask = useOwnerAction(() => TenantProfileService.requestAccountDeletion(), {
    done: (result) => result?.message || "Your request was sent to an administrator.",
    onDone: () => setAsking(false),
  })
  return (
    <Panel title="Your data">
      <div className="divide-y divide-border">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <div className="max-w-prose">
            <p className="text-sm font-medium text-foreground">Download a copy</p>
            <p className="text-sm text-muted-foreground">Your profile, sign-ins and activity, as one JSON file.</p>
          </div>
          <QuietButton disabled={download.isPending} onClick={() => download.mutate()}>
            {download.isPending ? "Preparing…" : "Download my data"}
          </QuietButton>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <div className="max-w-prose">
            <p className="text-sm font-medium text-foreground">Delete your account</p>
            <p className="text-sm text-muted-foreground">Another admin of your organization decides, or Data Insight when there is none. Nothing is deleted before that.</p>
          </div>
          <DangerButton onClick={() => setAsking(true)}>Ask to delete</DangerButton>
        </div>
      </div>
      <FormDialog
        open={asking} onClose={() => setAsking(false)} title="Ask to delete your account?" submit="Send request" danger
        description="The other admins of your organization get your request, or Data Insight when there are none. If the account is deleted you can no longer sign in."
        busy={ask.isPending} onSubmit={() => ask.mutate()}
      />
    </Panel>
  )
}
