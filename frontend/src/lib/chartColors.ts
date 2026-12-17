/**
 * Colors for charts, in the brand's green tones. Series that must be told apart
 * get clearly different shades; amber and slate are used last.
 */
export const BRAND_CHART_COLORS = [
  "#10b981", // emerald-500, the brand color
  "#0f766e", // teal-700
  "#34d399", // emerald-400
  "#14b8a6", // teal-500
  "#065f46", // emerald-800
  "#f59e0b", // amber-500
  "#64748b", // slate-500
  "#a7f3d0", // emerald-200
] as const

/** The color of series number `index`, repeating after the last one. */
export function chartColor(index: number): string {
  return BRAND_CHART_COLORS[index % BRAND_CHART_COLORS.length]
}
