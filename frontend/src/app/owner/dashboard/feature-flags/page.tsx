"use client"

import { useState } from "react"
import { FeatureFlags, NewFlagDialog } from "@/components/owner/features/FeatureFlags"
import { Notice, OwnerPage, PrimaryButton, RefreshButton } from "@/components/owner/ui"

export default function FeatureFlagsPage() {
  const [creating, setCreating] = useState(false)
  return (
    <OwnerPage
      title="Feature flags" description="Switches for parts of the product."
      actions={<><RefreshButton /><PrimaryButton onClick={() => setCreating(true)}>New flag</PrimaryButton></>}
    >
      <Notice>No part of the product reads these switches yet, so turning one on or off changes nothing for your customers.</Notice>
      <FeatureFlags onCreate={() => setCreating(true)} />
      {creating && <NewFlagDialog onClose={() => setCreating(false)} />}
    </OwnerPage>
  )
}
