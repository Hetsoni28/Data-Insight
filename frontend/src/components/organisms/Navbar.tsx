"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowRight, Menu, X } from "lucide-react"
import { Logo } from "@/components/atoms/Logo"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"

const NAV_LINKS = [
  { name: "How it works", id: "how-it-works" },
  { name: "AI Copilot", id: "copilot" },
  { name: "Excel Studio", id: "excel-studio" },
  { name: "Security", id: "security" },
  { name: "Pricing", id: "pricing" },
  { name: "FAQ", id: "faq" },
]

export function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  // Underline the section that is on screen
  useEffect(() => {
    const sections = NAV_LINKS.map((l) => document.getElementById(l.id)).filter(Boolean) as HTMLElement[]
    if (!sections.length) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
        if (visible) setActive(visible.target.id)
      },
      { rootMargin: "-45% 0px -50% 0px", threshold: [0, 0.25, 0.5] },
    )
    sections.forEach((s) => observer.observe(s))
    return () => observer.disconnect()
  }, [])

  const solid = scrolled || open

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,box-shadow] duration-200",
        solid
          ? "border-b border-slate-200/80 bg-white/95 shadow-[0_1px_0_rgba(15,23,42,0.03)] backdrop-blur-md"
          : "border-b border-transparent bg-transparent",
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-8 px-4 sm:px-6 lg:px-8">
        <Logo size={46} whiteMode={!solid} className="shrink-0" />

        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 lg:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.id}
              href={`/#${link.id}`}
              aria-current={active === link.id ? "true" : undefined}
              className={cn(
                "relative rounded-md px-3 py-2 text-[13.5px] font-medium transition-colors",
                solid ? "text-slate-600 hover:text-slate-950" : "text-white/80 hover:text-white",
                active === link.id && (solid ? "text-slate-950" : "text-white"),
              )}
            >
              {link.name}
              {active === link.id && (
                <span className={cn("absolute inset-x-3 -bottom-[13px] h-0.5 rounded-full", solid ? "bg-slate-900" : "bg-white")} />
              )}
            </a>
          ))}
        </nav>

        <div className="ml-auto hidden items-center gap-2 md:flex">
          <Link
            href="/login"
            className={cn(
              "rounded-md px-3 py-2 text-[13.5px] font-medium transition-colors",
              solid ? "text-slate-700 hover:bg-slate-100 hover:text-slate-950" : "text-white/90 hover:bg-white/10 hover:text-white",
            )}
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-md px-4 text-[13.5px] font-semibold shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-slate-400/50 outline-none",
              solid ? "bg-slate-950 text-white hover:bg-slate-800" : "bg-white text-slate-950 hover:bg-white/90",
            )}
          >
            Request access <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          className={cn(
            "ml-auto rounded-md p-2 transition-colors md:ml-0 lg:hidden",
            solid ? "text-slate-700 hover:bg-slate-100" : "text-white hover:bg-white/10",
          )}
        >
          <Menu className="h-5 w-5" />
        </button>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" showCloseButton={false} className="w-[300px] max-w-[85vw] gap-0 bg-white p-0 dark:bg-white">
          <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <Logo size={38} href={null} />
            <SheetClose asChild>
              <button type="button" aria-label="Close menu" className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                <X className="h-5 w-5" />
              </button>
            </SheetClose>
          </div>
          <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
            {NAV_LINKS.map((link) => (
              <SheetClose asChild key={link.id}>
                <a
                  href={`/#${link.id}`}
                  className="flex items-center rounded-md px-3 py-2.5 text-[15px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950"
                >
                  {link.name}
                </a>
              </SheetClose>
            ))}
          </nav>
          <div className="space-y-2 border-t border-slate-100 p-4">
            <Link href="/login" className="flex h-10 items-center justify-center rounded-md border border-slate-200 text-sm font-medium text-slate-800 hover:bg-slate-50">
              Sign in
            </Link>
            <Link href="/register" className="flex h-10 items-center justify-center gap-1.5 rounded-md bg-slate-950 text-sm font-semibold text-white hover:bg-slate-800">
              Request access <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </SheetContent>
      </Sheet>
    </header>
  )
}
