import Link from "next/link"
import { ArrowRight, ArrowUpRight } from "lucide-react"
import { Logo } from "@/components/atoms/Logo"

const COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "How it works", href: "/#how-it-works" },
      { label: "AI Copilot", href: "/#copilot" },
      { label: "Excel Studio", href: "/#excel-studio" },
      { label: "Scheduled reports", href: "/#dispatch" },
      { label: "Pricing", href: "/#pricing" },
    ],
  },
  {
    title: "Platform",
    links: [
      { label: "Architecture", href: "/#architecture" },
      { label: "Security & compliance", href: "/#security" },
      { label: "White-label", href: "/#whitelabel" },
      { label: "Comparison", href: "/#comparison" },
      { label: "FAQ", href: "/#faq" },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Sign in", href: "/login" },
      { label: "Request access", href: "/register" },
      { label: "Reset password", href: "/forgot-password" },
    ],
  },
]

export function Footer() {
  const year = new Date().getFullYear()

  return (
    <footer className="relative overflow-hidden bg-[#052e21] text-emerald-50/70">
      {/* A soft light from the top and a hairline, instead of a hard edge */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-64 w-[56rem] -translate-x-1/2 rounded-full bg-white/[0.035] blur-3xl" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 py-16 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-4">
            <Logo size={54} whiteMode />
            <p className="mt-5 max-w-sm text-sm leading-relaxed">
              Business intelligence for teams that would rather decide than build reports. Upload your data,
              ask questions in plain language and share live dashboards.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Link
                href="/register"
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-emerald-500 px-4 text-[13px] font-semibold text-[#052e21] transition-colors hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-400/50 outline-none"
              >
                Request access <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/login"
                className="inline-flex h-9 items-center rounded-md border border-white/15 px-4 text-[13px] font-medium text-emerald-50 transition-colors hover:border-white/30 hover:text-white focus-visible:ring-2 focus-visible:ring-white/30 outline-none"
              >
                Sign in
              </Link>
            </div>
          </div>

          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7 lg:col-start-6">
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-emerald-100/50">{column.title}</p>
                <ul className="mt-4 space-y-2.5">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <Link href={link.href} className="text-sm text-emerald-50/80 transition-colors hover:text-white">
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="flex flex-col gap-3 border-t border-white/10 py-6 text-[13px] text-emerald-100/60 sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} Data Insight. All rights reserved.</p>
          <p>
            Designed &amp; developed by{" "}
            <a
              href="https://www.hntech.in/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-white underline-offset-4 transition-colors hover:text-white hover:underline"
            >
              HN Tech <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </p>
        </div>
      </div>
    </footer>
  )
}
