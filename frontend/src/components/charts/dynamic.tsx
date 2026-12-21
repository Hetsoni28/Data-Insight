"use client"
/**
 * components/charts/dynamic.tsx
 *
 * Central registry of next/dynamic lazy-loaded wrappers for all chart-heavy
 * organism components. Importing from here instead of directly from the organism
 * defers the recharts/echarts bundle until the component is actually rendered
 * on screen — cutting initial page load JS significantly.
 *
 * Usage:
 *   import { DynamicOrganizationAnalytics } from "@/components/charts/dynamic"
 */
import dynamic from "next/dynamic"
import { Skeleton } from "@/components/ui/skeleton"

const ChartSkeleton = () => (
  <div className="w-full h-64 rounded-xl border border-slate-200/60 dark:border-white/10 overflow-hidden">
    <Skeleton className="w-full h-full" />
  </div>
)

// --- Organization Admin Dashboard ---------------------------------------------

export const DynamicOrganizationAnalytics = dynamic(
  () => import("@/components/organisms/OrganizationAnalytics").then((m) => m.OrganizationAnalytics),
  { ssr: false, loading: () => <ChartSkeleton /> }
)

// --- Analytics Center Pages (all roles) ---------------------------------------

export const DynamicViewerAnalyticsCenter = dynamic(
  () => import("@/components/organisms/analytics/ViewerAnalyticsCenter").then((m) => m.ViewerAnalyticsCenter),
  { ssr: false, loading: () => <ChartSkeleton /> }
)

export const DynamicManagerAnalyticsCenter = dynamic(
  () => import("@/components/organisms/analytics/ManagerAnalyticsCenter").then((m) => m.ManagerAnalyticsCenter),
  { ssr: false, loading: () => <ChartSkeleton /> }
)
