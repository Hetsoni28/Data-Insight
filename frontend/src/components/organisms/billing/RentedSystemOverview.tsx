"use client"

import React from "react"
import { motion } from "framer-motion"
import { HardDrive, Cpu, ArrowUpRight } from "lucide-react"
import { RentedResourcesData } from "@/lib/billing.service"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Button } from "@/components/ui/button"

interface RentedSystemOverviewProps {
  resources: RentedResourcesData | null
  onRequestExpansion: (type: "database" | "storage" | "ai_tokens" | "compute" | "backup") => void
}

export function RentedSystemOverview({ resources, onRequestExpansion }: RentedSystemOverviewProps) {
  if (!resources) return null

  const { storage, ai_processing: ai } = resources
  const percent = (used: number, limit: number | null) =>
    limit ? Math.min(100, Math.round((used / limit) * 100)) : 0
  const storageUsedPct = percent(storage.used_gb, storage.allocated_gb)
  const aiUsedPct = percent(ai.used_tokens, ai.monthly_quota_tokens)
  const features = Object.entries(ai.features_breakdown)

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">Rented System & Resource Allocations</h3>
          <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 font-medium">
            What your organization uses of its contracted capacity.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Storage */}
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
          <Card className="rounded-3xl border-slate-200/80 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl shadow-xl shadow-slate-900/5 hover:border-teal-500/30 transition-all">
            <CardHeader className="pb-3 flex flex-row items-start justify-between space-y-0">
              <div className="flex items-center gap-3.5">
                <div className="p-3 rounded-2xl bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 dark:text-white">
                    Storage
                  </CardTitle>
                  <CardDescription className="text-xs font-medium">
                    {resources.storage.files_count.toLocaleString()} files
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-2">
              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  <span>Storage Utilization</span>
                  <span className="font-mono">{storage.used_gb} GB / {storage.allocated_gb === null ? "Unlimited" : `${storage.allocated_gb} GB (${storageUsedPct}%)`}</span>
                </div>
                <Progress value={storageUsedPct} className="h-2 bg-slate-100 dark:bg-white/5" />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-white/5">
                <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-white/5 border border-slate-200/60 dark:border-white/5 text-center">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Datasets</span>
                  <span className="font-black text-slate-900 dark:text-white text-base font-mono">{resources.storage.datasets_count}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-white/5 border border-slate-200/60 dark:border-white/5 text-center">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Reports</span>
                  <span className="font-black text-slate-900 dark:text-white text-base font-mono">{resources.storage.reports_count}</span>
                </div>
              </div>

              <div className="pt-1 flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onRequestExpansion("storage")}
                  className="text-xs text-teal-600 dark:text-teal-400 hover:text-teal-700 hover:bg-teal-500/10 font-bold p-2 rounded-xl h-auto transition-all"
                >
                  Add Storage Allocation <ArrowUpRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* AI processing */}
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
          <Card className="rounded-3xl border-slate-200/80 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl shadow-xl shadow-slate-900/5 hover:border-emerald-500/30 transition-all">
            <CardHeader className="pb-3 flex flex-row items-start justify-between space-y-0">
              <div className="flex items-center gap-3.5">
                <div className="p-3 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <Cpu className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 dark:text-white">
                    AI Processing Engine
                  </CardTitle>
                  <CardDescription className="text-xs font-medium">
                    {resources.ai_processing.total_requests.toLocaleString()} requests this month
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-2">
              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  <span>Monthly AI Tokens Allocation</span>
                  <span className="font-mono">{ai.used_tokens.toLocaleString()} / {ai.monthly_quota_tokens === null ? "Unlimited" : `${ai.monthly_quota_tokens.toLocaleString()} (${aiUsedPct}%)`}</span>
                </div>
                <Progress value={aiUsedPct} className="h-2 bg-slate-100 dark:bg-white/5" />
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/5">
                <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Tokens by Feature</span>
                {features.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No AI usage this month.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {features.map(([name, usage]) => (
                      <div key={name} className="flex justify-between p-2.5 rounded-xl bg-slate-50/80 dark:bg-white/5 border border-slate-200/60 dark:border-white/5">
                        <span className="font-semibold text-slate-600 dark:text-slate-300 capitalize">{name.replace(/_/g, " ")}</span>
                        <span className="font-black text-slate-900 dark:text-white font-mono">
                          {usage.tokens.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-1 flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onRequestExpansion("ai_tokens")}
                  className="text-xs text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 hover:bg-emerald-500/10 font-bold p-2 rounded-xl h-auto transition-all"
                >
                  Increase Token Quota <ArrowUpRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </motion.div>

      </div>
    </div>
  )
}
