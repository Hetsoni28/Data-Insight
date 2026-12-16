"use client";

import React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ViewerAnalyticsFiltersProps {
  onRefresh: () => void;
  isLoading: boolean;
}

export const ViewerAnalyticsFilters = React.memo(function ViewerAnalyticsFilters({ onRefresh, isLoading }: ViewerAnalyticsFiltersProps) {
  return (
    <div className="flex items-center justify-end py-2 px-5 bg-white/70 dark:bg-slate-900/40 backdrop-blur-xl rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-sm mb-6">
      {/* Actions */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onRefresh()}
          disabled={isLoading}
          className="text-slate-500 hover:text-emerald-700 dark:text-slate-400 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 gap-2 font-semibold transition-all h-9 px-3 rounded-lg"
        >
          <RefreshCw className={cn("w-4 h-4", isLoading && "animate-spin")} />
          {isLoading ? "Loading…" : "Refresh"}
        </Button>
      </div>
    </div>
  );
});
