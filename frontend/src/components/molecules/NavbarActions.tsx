"use client"

import { useRouter, usePathname } from "next/navigation"
import { Loader2, Search, Upload } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { NotificationsMenu } from "@/components/molecules/NotificationsMenu"
import { ThemeMenu } from "@/components/molecules/ThemeMenu"
import { useWorkspaceStore } from "@/store/workspaceStore"

interface NavbarActionsProps {
  onSearchClick: () => void
  onUploadClick?: () => void
  showUploadButton?: boolean
}

export function NavbarActions({ onSearchClick, onUploadClick, showUploadButton = true }: NavbarActionsProps) {
  const router = useRouter()
  const pathname = usePathname()
  const { activeWs, loadingWs } = useWorkspaceStore()

  const roleMatch = pathname?.match(/^\/(owner|organization-admin|manager|analyst|viewer)/)
  const basePath = roleMatch ? roleMatch[0] : "/analyst"
  const isOwner = basePath === "/owner"

  const handleUploadClick = () => {
    if (loadingWs) {
      toast.info("Loading workspace, please try again in a moment.")
      return
    }
    // The platform owner uploads without a workspace of their own
    if (!activeWs && !isOwner) {
      toast.error("No workspace found. Redirecting to setup...")
      router.push("/onboarding")
      return
    }
    if (onUploadClick) onUploadClick()
    else router.push(`${basePath}/dashboard/upload-dataset`)
  }

  return (
    <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
      {/* Search: a field on larger screens, an icon on phones */}
      <button
        type="button"
        onClick={onSearchClick}
        className="hidden h-9 w-60 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 text-left text-[13px] text-slate-500 transition-colors hover:border-slate-300 hover:bg-white focus-visible:ring-2 focus-visible:ring-slate-400/40 outline-none lg:flex dark:border-white/10 dark:bg-white/5 dark:text-slate-400 dark:hover:border-white/20"
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="flex-1">Search…</span>
        <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-slate-500 dark:border-white/15 dark:bg-white/10 dark:text-slate-400">
          Ctrl K
        </kbd>
      </button>
      <button
        type="button"
        onClick={onSearchClick}
        aria-label="Search"
        className="rounded-md p-2 max-sm:p-[13px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <Search className="h-[18px] w-[18px]" />
      </button>

      <ThemeMenu />
      <NotificationsMenu allHref={isOwner ? "/owner/dashboard/notifications" : undefined} />

      {showUploadButton && (
        <>
          <span className="mx-1 hidden h-5 w-px bg-slate-200 sm:block dark:bg-white/10" aria-hidden />
          <Button
            onClick={handleUploadClick}
            disabled={loadingWs}
            aria-label="Upload dataset"
            className="h-9 max-sm:size-11 gap-2 rounded-md bg-emerald-700 px-3 text-[13px] font-medium text-white shadow-sm hover:bg-emerald-800 sm:px-3.5 dark:bg-emerald-700 dark:hover:bg-emerald-800"
          >
            {loadingWs ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            <span className="hidden sm:inline">Upload dataset</span>
          </Button>
        </>
      )}
    </div>
  )
}
