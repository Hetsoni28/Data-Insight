import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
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
    <footer className="bg-[#052e21] text-emerald-50/70">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 py-16 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-4">
            <Logo size={58} whiteMode />
            <p className="mt-5 max-w-sm text-sm leading-relaxed">
              Business intelligence for teams that would rather decide than build reports. Upload your data,
              ask questions in plain language and share live dashboards.
            </p>
            <Link
              href="/register"
              className="mt-6 inline-flex h-9 items-center gap-1.5 rounded-md bg-emerald-500 px-4 text-[13px] font-semibold text-[#052e21] transition-colors hover:bg-emerald-400"
            >
              Request access <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>

          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7 lg:col-start-6">
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <p className="text-[13px] font-semibold text-white">{column.title}</p>
                <ul className="mt-4 space-y-3">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <Link href={link.href} className="text-sm transition-colors hover:text-white">
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="flex flex-col gap-3 border-t border-white/10 py-6 text-[13px] sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} Data Insight. All rights reserved.</p>
          <p>
            Designed &amp; developed by{" "}
            <a
              href="https://www.hntech.in/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-white underline-offset-4 hover:underline"
            >
              HN Tech
            </a>
          </p>
        </div>
      </div>
    </footer>
  )
}
