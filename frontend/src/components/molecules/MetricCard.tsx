"use client";

import { motion } from "framer-motion";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

interface MetricCardProps {
  title: string;
  value: string | number;
  /** Change in percent. Leave it out when there is nothing to compare with. */
  trend?: number | null;
  trendLabel?: string;
  icon: React.ReactNode;
  sparklineData?: any[];
  sparklineKey?: string;
  color?: "emerald" | "blue" | "rose" | "amber" | "violet";
  delay?: number;
}

/** Pure-SVG sparkline — zero library cost, identical visual to recharts AreaChart */
function InlineSvgSparkline({
  data,
  dataKey,
  stroke,
  gradientId,
}: {
  data: any[];
  dataKey: string;
  stroke: string;
  gradientId: string;
}) {
  if (!data || data.length < 2) return null;

  const values: number[] = data.map((d) => Number(d[dataKey] ?? 0));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;

  const W = 100;
  const H = 64;
  const pad = 2;

  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (W - pad * 2);
    const y = H - pad - ((v - min) / range) * (H - pad * 2);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const polyline = pts.join(" ");
  const firstX = pad.toFixed(2);
  const lastX = (pad + (W - pad * 2)).toFixed(2);
  const polygon = `${polyline} ${lastX},${H} ${firstX},${H}`;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="w-full h-full"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor={stroke} stopOpacity={0.8} />
          <stop offset="95%" stopColor={stroke} stopOpacity={0} />
        </linearGradient>
      </defs>
      <polygon points={polygon} fill={`url(#${gradientId})`} />
      <polyline
        points={polyline}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function MetricCard({
  title,
  value,
  trend,
  trendLabel,
  icon,
  sparklineData = [],
  sparklineKey = "value",
  color = "emerald",
  delay = 0,
}: MetricCardProps) {
  const hasTrend = trend !== undefined && trend !== null;
  const isPositive = (trend ?? 0) > 0;
  const isNeutral = trend === 0;
  const TrendIcon = isNeutral ? Minus : isPositive ? ArrowUpRight : ArrowDownRight;

  const colorConfig = {
    emerald: { bg: "bg-emerald-50 dark:bg-emerald-500/10", text: "text-emerald-600 dark:text-emerald-400", stroke: "#10b981" },
    blue:    { bg: "bg-teal-50 dark:bg-teal-500/10",       text: "text-teal-600 dark:text-teal-400",       stroke: "#14b8a6" },
    rose:    { bg: "bg-rose-50 dark:bg-rose-500/10",       text: "text-rose-600 dark:text-rose-400",       stroke: "#f43f5e" },
    amber:   { bg: "bg-amber-50 dark:bg-amber-500/10",     text: "text-amber-600 dark:text-amber-400",     stroke: "#f59e0b" },
    violet:  { bg: "bg-emerald-50 dark:bg-emerald-500/10",   text: "text-emerald-600 dark:text-emerald-400",   stroke: "#34d399" },
  };

  const theme = colorConfig[color];
  const gradientId = `sparkline-${title.replace(/\s+/g, "-")}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: "easeOut" }}
      className="group relative overflow-hidden bg-white dark:bg-white/5 border border-slate-200/60 dark:border-white/10 rounded-none p-5 hover:shadow-lg transition-all duration-300"
    >
      <div className="relative z-10 flex flex-col h-full justify-between">
        <div className="flex items-start justify-between mb-4">
          <div className={cn("p-2.5 rounded-xl", theme.bg, theme.text)}>
            {icon}
          </div>
          {hasTrend && (
            <div title={trendLabel} className="flex items-center gap-1.5 bg-slate-50 dark:bg-white/5 px-2 py-1 rounded-md border border-slate-100 dark:border-white/10">
              <TrendIcon className={cn("h-3.5 w-3.5", isNeutral ? "text-slate-400" : isPositive ? "text-emerald-500" : "text-rose-500")} />
              <span className={cn("text-xs font-semibold", isNeutral ? "text-slate-500 dark:text-slate-400" : isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                {Math.abs(trend)}%
              </span>
            </div>
          )}
        </div>

        <div>
          <h4 className="text-sm font-medium text-slate-500 dark:text-slate-400 mb-1">{title}</h4>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              {value}
            </span>
          </div>
        </div>
      </div>

      {/* Background Sparkline — pure SVG, zero library cost */}
      {sparklineData.length > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-16 opacity-20 group-hover:opacity-40 transition-opacity duration-500 pointer-events-none">
          <InlineSvgSparkline
            data={sparklineData}
            dataKey={sparklineKey}
            stroke={theme.stroke}
            gradientId={gradientId}
          />
        </div>
      )}
    </motion.div>
  );
}
