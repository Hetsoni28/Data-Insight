"use client"
import { WelcomeOverlay } from "@/components/organisms/welcome/WelcomeOverlay"
import { Users, Database, LayoutDashboard, BarChart2, Brain, Settings, UploadCloud, LayoutTemplate, FileSpreadsheet, Activity, User, Receipt, Layers } from "lucide-react"
import DashboardSidebar, { NavItem } from "@/components/layouts/dashboard/DashboardSidebar"
import DashboardNavbar from "@/components/layouts/dashboard/DashboardNavbar"
import { DashboardFooter } from "@/components/molecules/DashboardFooter"
import { SupportAccessBanner } from "@/components/molecules/SupportAccessBanner"
import { useEffect } from "react"
import { useQuery } from "@tanstack/react-query"
import api from "@/lib/api"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useRouter } from "next/navigation"
import { useRealtimeSync } from "@/hooks/useRealtimeSync"
import type { User as UserType } from "@/types"
import { PageSkeleton } from "@/components/organisms/PageSkeleton"

const MEMBER_NAV: { icon: typeof Users; label: string; href: string; permission?: string; allowedRoles: string[] }[] = [
  { icon: LayoutDashboard, label: "Home", href: "/dashboard", allowedRoles: ["organization-admin", "manager", "analyst", "viewer", "org_admin"] },
  
  { icon: Users, label: "Team Management", href: "/dashboard/team", allowedRoles: ["organization-admin", "org_admin"] },
  
  { icon: Database, label: "Datasets", href: "/dashboard/datasets", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst", "viewer"] },
  { icon: UploadCloud, label: "Upload Dataset", href: "/dashboard/upload-dataset", permission: "DATASET_UPLOAD", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst"] },
  
  { icon: Brain, label: "AI Copilot", href: "/dashboard/ai", permission: "AI_CHAT", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst", "viewer"] },
  
  { icon: LayoutTemplate, label: "Dashboard Builder", href: "/dashboard/builder", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst"] },
  
  { icon: BarChart2, label: "Charts", href: "/dashboard/charts", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst"] },
  
  { icon: FileSpreadsheet, label: "Reports", href: "/dashboard/reports", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst", "viewer"] },
  
  { icon: Activity, label: "Analytics", href: "/dashboard/analytics", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst", "viewer"] },

  { icon: Layers, label: "Workspaces", href: "/dashboard/workspaces", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst", "viewer"] },
  
  { icon: Settings, label: "Org Settings", href: "/dashboard/settings", allowedRoles: ["organization-admin", "org_admin"] },
  { icon: Receipt, label: "Billing", href: "/dashboard/billing", allowedRoles: ["organization-admin", "org_admin"] },
  
  { icon: User, label: "Profile", href: "/dashboard/profile", allowedRoles: ["organization-admin", "org_admin", "manager", "analyst", "viewer"] },
]

interface MemberLayoutProps {
  children: React.ReactNode
  user?: UserType
  handleLogout: () => void
}

export function MemberLayout({ children, user, handleLogout }: MemberLayoutProps) {
  const router = useRouter()
  const { workspaces, activeWs, loadingWs, setWorkspaces, setActiveWs, setLoadingWs } = useWorkspaceStore()

  // Real-time sync — invalidates queries when any org member uploads/creates/deletes
  useRealtimeSync()

  // Cache workspaces for 5 minutes — no re-fetch on every route change
  const { data: workspaceData, isLoading: wsLoading } = useQuery({
    queryKey: ["workspaces", user?.tenant_id],
    queryFn: () => api.get("/workspaces").then((r) => r.data),
    enabled: !!user?.tenant_id,
    staleTime: 5 * 60 * 1000,  // 5 minutes — serve from cache on navigation
    gcTime: 10 * 60 * 1000,
  })

  // Sync React Query result into Zustand workspace store
  useEffect(() => {
    setLoadingWs(wsLoading)
    if (workspaceData && workspaceData.length > 0) {
      setWorkspaces(workspaceData)
      const currentActive = useWorkspaceStore.getState().activeWs
      const stillExists = currentActive && workspaceData.find((w: any) => w.id === currentActive.id)
      if (!stillExists) {
        setActiveWs(workspaceData[0])
      }
    } else if (workspaceData) {
      setWorkspaces([])
      setActiveWs(null)
    }
  }, [workspaceData, wsLoading, setWorkspaces, setActiveWs, setLoadingWs])

  // Fallback: If workspaces are loaded but activeWs is not set, auto-select it
  useEffect(() => {
    if (workspaces.length > 0 && !activeWs) {
      setActiveWs(workspaces[0])
    }
  }, [workspaces, activeWs, setActiveWs])

  // Someone without an organization can't use any of these pages: set one up
  // first. An admin whose organization has no workspace yet creates one.
  const needsSetup = !!user && !user.tenant_id
  const needsWorkspace = !!user && ["org_admin", "organization-admin", "tenant_admin"].includes(user.role)
    && Array.isArray(workspaceData) && workspaceData.length === 0
  useEffect(() => {
    if (needsSetup || needsWorkspace) router.replace("/onboarding")
  }, [needsSetup, needsWorkspace, router])

  // Filter nav items based on the user's specific role (org_admin, manager, etc.)
  const getBasePath = (role: string) => {
    if (role === "org_admin" || role === "organization-admin") return "/organization-admin"
    return `/${role}`
  }

  // A custom role can switch off what the basic role allows
  const may = (permission?: string) => !permission || !user?.permissions || user.permissions.includes(permission)

  const navItems: NavItem[] = MEMBER_NAV.filter(item =>
    item.allowedRoles.includes(user?.role ?? "") && may(item.permission)
  ).map(({ icon, label, href }) => ({
    icon,
    label,
    href: href.replace("/dashboard", `${getBasePath(user?.role ?? "")}/dashboard`)
  }))

  if (needsSetup) return <PageSkeleton variant="form" bare label="Setting up your organization" />

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-white/5 overflow-hidden">
      <DashboardSidebar
        user={user}
        workspaces={workspaces}
        activeWs={activeWs}
        loadingWs={loadingWs}
        navGroups={[{ title: "Menu", items: navItems }]}
        handleLogout={handleLogout}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        <SupportAccessBanner />
        <DashboardNavbar
          onUploadClick={() => router.push(`${getBasePath(user?.role ?? "")}/dashboard/upload-dataset`)}
          showUploadButton={["analyst", "organization-admin", "org_admin", "manager"].includes(user?.role ?? "") && may("DATASET_UPLOAD")}
        />
        <main className="relative z-0 flex flex-1 flex-col overflow-y-auto">
          <div className="flex-1">{children}</div>
          <DashboardFooter />
        </main>
      </div>
      <WelcomeOverlay user={user} />
    </div>
  )
}
