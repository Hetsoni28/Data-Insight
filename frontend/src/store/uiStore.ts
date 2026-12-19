import { create } from "zustand"
import { persist } from "zustand/middleware"

interface UiState {
  /** The menu drawer on phones */
  mobileNavOpen: boolean
  setMobileNavOpen: (open: boolean) => void
  /** The desktop sidebar shows icons only; remembered between visits */
  sidebarCollapsed: boolean
  toggleSidebar: () => void
  /** Sidebar sections the person folded away; remembered between visits */
  closedGroups: string[]
  toggleGroup: (title: string) => void
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      mobileNavOpen: false,
      setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
      sidebarCollapsed: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      closedGroups: [],
      toggleGroup: (title) =>
        set((s) => ({
          closedGroups: s.closedGroups.includes(title)
            ? s.closedGroups.filter((t) => t !== title)
            : [...s.closedGroups, title],
        })),
    }),
    {
      name: "ui-v1",
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed, closedGroups: s.closedGroups }),
    },
  ),
)
