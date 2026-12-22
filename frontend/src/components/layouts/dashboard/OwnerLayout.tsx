"use client"
import { WelcomeOverlay } from "@/components/organisms/welcome/WelcomeOverlay"
import DashboardSidebar from "@/components/layouts/dashboard/DashboardSidebar"
import DashboardNavbar from "@/components/layouts/dashboard/DashboardNavbar"
import { DashboardFooter } from "@/components/molecules/DashboardFooter"
import { useEffect } from "react"
import { useQuery } from "@tanstack/react-query"
import api from "@/lib/api"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { usePathname, useRouter } from "next/navigation"
import { useRealtimeSync } from "@/hooks/useRealtimeSync"
import { Button } from "@/components/ui/button"
import type { User as UserType } from "@/types"

import { 
  LayoutDashboard, Users, Building, Database, Brain, FileSpreadsheet, Receipt, 
  Settings, Activity, User, CreditCard, PieChart, Code, HardDrive, ShieldCheck, 
  LifeBuoy, Bell, ToggleLeft, ActivitySquare, Link, Zap, LayoutTemplate, Filter, Upload, LineChart, Cpu
} from "lucide-react"

export interface NavItem {
  icon: any;
  label: string;
  href: string;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

// Grouped by what the owner does: watch the platform, look after customers, read the
// numbers, work with the data of the own organization, run the platform, keep it safe.
const OWNER_NAV_GROUPS: NavGroup[] = [
  {
    title: "Overview",
    items: [
      { icon: LayoutDashboard, label: "Dashboard", href: "/owner/dashboard" },
      { icon: Bell, label: "Notifications", href: "/owner/dashboard/notifications" },
      { icon: Brain, label: "AI Copilot", href: "/owner/dashboard/ai" },
    ]
  },
  {
    title: "Customers",
    items: [
      { icon: Building, label: "Organizations", href: "/owner/dashboard/organizations" },
      { icon: Filter, label: "Leads", href: "/owner/dashboard/leads" },
      { icon: Users, label: "Users", href: "/owner/dashboard/users" },
      { icon: CreditCard, label: "Subscriptions", href: "/owner/dashboard/subscriptions" },
      { icon: LifeBuoy, label: "Support Center", href: "/owner/dashboard/support" },
    ]
  },
  {
    title: "Analytics",
    items: [
      { icon: Receipt, label: "Revenue", href: "/owner/dashboard/revenue" },
      { icon: Zap, label: "AI Usage", href: "/owner/dashboard/ai-usage" },
      { icon: LineChart, label: "Platform Analytics", href: "/owner/dashboard/analytics" },
    ]
  },
  {
    title: "Your organization",
    items: [
      { icon: Database, label: "Datasets", href: "/owner/dashboard/datasets" },
      { icon: Upload, label: "Upload Dataset", href: "/owner/dashboard/upload-dataset" },
      { icon: PieChart, label: "Charts", href: "/owner/dashboard/charts" },
      { icon: LayoutTemplate, label: "Dashboard Builder", href: "/owner/dashboard/builder" },
      { icon: FileSpreadsheet, label: "Reports", href: "/owner/dashboard/reports" },
      { icon: Settings, label: "Settings", href: "/owner/dashboard/settings" },
    ]
  },
  {
    title: "Platform",
    items: [
      { icon: ActivitySquare, label: "Monitoring", href: "/owner/dashboard/monitoring" },
      { icon: Code, label: "API", href: "/owner/dashboard/api" },
      { icon: HardDrive, label: "Storage", href: "/owner/dashboard/storage" },
      { icon: Cpu, label: "AI Providers", href: "/owner/dashboard/ai-providers" },
      { icon: Link, label: "Webhooks", href: "/owner/dashboard/integrations" },
      { icon: ToggleLeft, label: "Feature Flags", href: "/owner/dashboard/feature-flags" },
    ]
  },
  {
    title: "Security",
    items: [
      { icon: ShieldCheck, label: "Security", href: "/owner/dashboard/security" },
      { icon: Activity, label: "Audit Logs", href: "/owner/dashboard/audit-logs" },
      { icon: User, label: "Profile", href: "/owner/dashboard/profile" },
    ]
  }
]

/** Pages that work with the data of one's own organization. Most owners have none. */
const ORGANIZATION_PAGES = ["upload-dataset", "datasets", "reports", "builder", "charts", "ai", "settings"].map(
  page => `/owner/dashboard/${page}`
)

interface OwnerLayoutProps {
  children: React.ReactNode
  user?: UserType
  handleLogout: () => void
}

export function OwnerLayout({ children, user, handleLogout }: OwnerLayoutProps) {
  const router = useRouter()
  const pathname = usePathname()
  const noOrganization = !!user && !user.tenant_id
  const unavailable = noOrganization && ORGANIZATION_PAGES.some(
    page => pathname === page || pathname.startsWith(`${page}/`)
  )
  const navGroups = noOrganization
    ? OWNER_NAV_GROUPS.map(group => ({
        ...group,
        items: group.items.filter(item => !ORGANIZATION_PAGES.includes(item.href)),
      })).filter(group => group.items.length > 0)
    : OWNER_NAV_GROUPS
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

  // Fallback: If workspaces are loaded but activeWs is not set (e.g. from onboarding state), auto-select it
  useEffect(() => {
    if (workspaces.length > 0 && !activeWs) {
      setActiveWs(workspaces[0])
    }
  }, [workspaces, activeWs, setActiveWs])

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden">
      <DashboardSidebar
        user={user}
        workspaces={workspaces}
        activeWs={activeWs}
        loadingWs={loadingWs}
        navGroups={navGroups}
        handleLogout={handleLogout}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* No upload button in the top bar: each owner page has one main action of its own,
            and uploading is in the menu and on the Datasets page. */}
        <DashboardNavbar onUploadClick={() => router.push('/owner/dashboard/upload-dataset')} showUploadButton={false} />
        <main className="relative z-0 flex flex-1 flex-col overflow-y-auto bg-slate-50/50 dark:bg-background transition-colors duration-200">
          <div className="flex-1">
          {unavailable ? (
            <div className="max-w-lg mx-auto mt-24 px-6 text-center space-y-4">
              <h1 className="text-xl font-bold">This page needs an organization</h1>
              <p className="text-sm text-muted-foreground">
                Your owner account manages the platform and belongs to no organization, so there is
                no data to show here. Members of an organization find this page in their own dashboard.
              </p>
              <Button onClick={() => router.push("/owner/dashboard/organizations")}>Go to Organizations</Button>
            </div>
          ) : children}
          </div>
          <DashboardFooter />
        </main>
      </div>
      <WelcomeOverlay user={user} />
    </div>
  )
}
