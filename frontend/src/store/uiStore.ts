import { create } from "zustand"
import { persist } from "zustand/middleware"

interface UiState {
  /** The menu drawer on phones */
  mobileNavOpen: boolean
  setMobileNavOpen: (open: boolean) => void
  /** The desktop sidebar shows icons only; remembered between visits */
  sidebarCollapsed: boolean
  toggleSidebar: () => void
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      mobileNavOpen: false,
      setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
      sidebarCollapsed: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    }),
    { name: "ui-v1", partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed }) },
  ),
)
