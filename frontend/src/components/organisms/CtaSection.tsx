"use client"

import React from "react"
import Link from "next/link"
import { motion } from "framer-motion"
import { ArrowRight, Mail } from "lucide-react"
import { Button } from "@/components/ui/button"

export function CtaSection() {
  return (
    <section className="py-20 sm:py-24 px-4 sm:px-8 lg:px-16 bg-slate-50 overflow-hidden border-t border-slate-200 dark:bg-[#0f1115] dark:border-white/[0.06]">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-4xl mx-auto text-center space-y-6"
      >
        <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-950 leading-tight dark:text-white">
          Deploy a Dedicated Enterprise AI Platform{" "}
          <span className="text-emerald-600 dark:text-emerald-400">For Your Organization.</span>
        </h2>

        <p className="text-base sm:text-lg text-slate-600 max-w-2xl dark:text-zinc-400 mx-auto leading-relaxed">
          Provision your private single-tenant instance with custom domain white-labeling,
          living Excel formula compilation, autonomous executive briefings, and 24/7 dedicated engineering support.
        </p>

        <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-4">
          <Button
            asChild
            size="lg"
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold h-12 px-8 text-sm rounded-lg shadow-[0_1px_2px_rgba(6,78,59,0.2),0_8px_20px_-8px_rgba(5,150,105,0.55)] dark:bg-emerald-500 dark:text-white dark:hover:bg-emerald-600 w-full sm:w-auto transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
          >
            <Link href="/register" className="inline-flex items-center justify-center gap-2 whitespace-nowrap">
              <span>Request System Access</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Link>
          </Button>

          <Button
            asChild
            variant="outline"
            size="lg"
            className="border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 hover:border-slate-400 text-sm font-medium h-12 px-7 rounded-lg dark:border-white/15 dark:bg-transparent dark:text-zinc-200 dark:hover:bg-white/[0.05] w-full sm:w-auto whitespace-nowrap cursor-pointer"
          >
            <a href="mailto:licensing@datainsight.com" className="inline-flex items-center gap-2">
              <Mail className="h-4 w-4 shrink-0" />
              <span>Contact Licensing Team</span>
            </a>
          </Button>
        </div>
      </motion.div>
    </section>
  )
}
