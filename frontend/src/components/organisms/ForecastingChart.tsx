"use client";

import { useEffect, useState } from "react";
import { ComposedChart, Area, Line, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import { TrendingUp } from "lucide-react";
import api from "@/lib/api";

export function ForecastingChart() {
  const [data, setData] = useState<any[]>([]);
  const [growth, setGrowth] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const res = await api.get("/owner/analytics/forecast");
        setData(res.data.data);
        setGrowth(res.data.monthly_growth_percent ?? null);
      } catch (error) {
        console.error("Failed to load forecast analytics", error);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  if (!mounted) return <div className="w-full h-[300px] rounded-xl bg-slate-100 dark:bg-white/10 animate-pulse" />

  if (loading) {
    return <div className="h-full w-full bg-slate-100 dark:bg-white/10 rounded-2xl animate-pulse" />;
  }

  return (
    <div className="h-full w-full flex flex-col">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-emerald-500" />
            Revenue Forecast
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">Continues the average monthly growth of recent paid invoices.</p>
        </div>
        <div className="px-3 py-1 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 rounded-full text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          {growth === null ? "—" : `${growth > 0 ? "+" : ""}${growth}% per month`}
        </div>
      </div>
      
      <div className="h-[380px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="colorActual" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
            <XAxis 
              dataKey="month" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: 'currentColor', fontSize: 12, opacity: 0.5 }} 
              dy={10} 
            />
            <YAxis 
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: 'currentColor', fontSize: 12, opacity: 0.5 }} 
              tickFormatter={(value) => {
                if (value >= 1000000) return `$${(value / 1000000).toFixed(1)}M`;
                if (value >= 1000) return `$${(value / 1000).toFixed(0)}k`;
                return `$${value}`;
              }}
              dx={-5}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--card)',
                borderColor: 'var(--border)',
                borderRadius: '12px',
                color: 'var(--card-foreground)'
              }}
              itemStyle={{ color: 'var(--foreground)' }}
              formatter={(value: any, name: any) => [
                `$${Number(value || 0).toLocaleString()}`, 
                name === "mrr_actual" ? "Actual MRR" : "Forecasted MRR"
              ]}
            />
            <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: '12px', opacity: 0.8 }} />
            
            {/* Actual Data (Solid Area) */}
            <Area
              type="monotone"
              dataKey="mrr_actual"
              name="Actual MRR"
              stroke="#10b981"
              strokeWidth={3}
              fillOpacity={1}
              fill="url(#colorActual)"
              activeDot={{ r: 6, strokeWidth: 0, fill: "#10b981" }}
            />

            {/* Forecast Data (Dashed Line) */}
            <Line
              type="monotone"
              dataKey="mrr_forecast"
              name="Forecasted MRR"
              stroke="#0ea5e9"
              strokeWidth={3}
              strokeDasharray="5 5"
              dot={false}
              activeDot={{ r: 6, strokeWidth: 0, fill: "#0ea5e9" }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
