"use client"
import { Suspense } from "react"
import { PageSkeleton } from "@/components/organisms/PageSkeleton"
import { OnboardingFlow } from "@/components/organisms/onboarding/OnboardingFlow"

export default function OnboardingPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="form" bare label="Getting things ready" />}>
      <OnboardingFlow />
    </Suspense>
  )
}
