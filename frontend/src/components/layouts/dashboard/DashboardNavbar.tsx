"use client"

import { useState } from "react"
import { Menu } from "lucide-react"
import { CommandPalette } from "@/components/organisms/CommandPalette"
import { NavbarActions } from "@/components/molecules/NavbarActions"
import { NavbarBreadcrumbs } from "@/components/molecules/NavbarBreadcrumbs"
import { useUiStore } from "@/store/uiStore"

export default function Navbar({ onUploadClick, showUploadButton = true }: { onUploadClick?: () => void; showUploadButton?: boolean }) {
  const [isCommandOpen, setIsCommandOpen] = useState(false)
  const openMenu = useUiStore((s) => s.setMobileNavOpen)

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white/90 px-3 backdrop-blur-md sm:px-5 lg:px-6 dark:border-white/[0.06] dark:bg-[#0b0c0f]/85">
        <button
          type="button"
          onClick={() => openMenu(true)}
          aria-label="Open menu"
          className="-ml-1 rounded-md p-2 max-sm:p-[13px] text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 md:hidden dark:text-slate-300 dark:hover:bg-white/10"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <NavbarBreadcrumbs />
        </div>
        <NavbarActions
          onSearchClick={() => setIsCommandOpen(true)}
          onUploadClick={onUploadClick}
          showUploadButton={showUploadButton}
        />
      </header>
      <CommandPalette isOpen={isCommandOpen} setIsOpen={setIsCommandOpen} />
    </>
  )
}
