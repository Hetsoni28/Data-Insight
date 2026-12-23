"use client"

import Link from "next/link"
import { motion, useReducedMotion } from "framer-motion"
import { ArrowLeft } from "lucide-react"
import { Logo } from "@/components/atoms/Logo"
import { AuthShowcase, type ShowcaseVariant } from "@/components/organisms/auth/AuthShowcase"

interface AuthLayoutProps {
  children: React.ReactNode
  variant: ShowcaseVariant
  /** For invitations: shown in the side panel */
  orgName?: string
  role?: string
}

export function AuthLayout({ children, variant, orgName, role }: AuthLayoutProps) {
  const reduced = useReducedMotion()
  return (
    <div className="grid min-h-dvh bg-white font-sans text-slate-900 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* Form side */}
      <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10 lg:px-14 xl:px-20">
        <motion.header
          initial={reduced ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="flex items-center justify-between"
        >
          <Logo size={40} onLight />
          <Link
            href="/"
            className="group inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] font-medium text-slate-500 outline-none transition-colors hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
            Back to site
          </Link>
        </motion.header>

        <main className="flex flex-1 items-center justify-center py-6 sm:py-8">
          <div className="w-full max-w-[400px]">{children}</div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-400">
          <span>© {new Date().getFullYear()} Data Insight</span>
          <a href="https://www.hntech.in/" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-slate-600">
            Designed &amp; developed by HN Tech
          </a>
        </footer>
      </div>

      {/* Showcase side */}
      <aside aria-hidden className="relative hidden overflow-hidden border-l border-slate-200/80 bg-slate-50 lg:block">
        <AuthShowcase variant={variant} orgName={orgName} role={role} />
      </aside>
    </div>
  )
}
