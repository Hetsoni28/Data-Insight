import api from "@/lib/api"
import { type Page } from "@/components/owner/data"
import { type Option } from "@/components/owner/ui"

export async function loadAll<T>(path: string, params: Record<string, string>): Promise<T[]> {
  const used = Object.fromEntries(Object.entries(params).filter(([, value]) => value))
  const rows: T[] = []
  for (;;) {
    const { data } = await api.get<Page<T>>(path, { params: { ...used, limit: 200, skip: rows.length } })
    rows.push(...data.data)
    if (!data.data.length || rows.length >= (data.total ?? 0)) return rows
  }
}

export const toOptions = (states: Record<string, { label: string }>): Option[] => Object.entries(states).map(([value, { label }]) => ({ value, label }))
