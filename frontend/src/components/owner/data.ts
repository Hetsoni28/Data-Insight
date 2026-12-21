"use client"

import { useEffect, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import api from "@/lib/api"

type Params = Record<string, string | number | boolean | undefined | null>

/** Empty filters are left out, so they do not reach the backend as "". */
const clean = (params?: Params) =>
  Object.fromEntries(Object.entries(params ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== ""))

/** Loads something for an owner page. Every key starts with "owner", so one refresh covers all. */
export function useOwnerData<T>(path: string, params?: Params, options?: { every?: number | ((data?: T) => number | false); enabled?: boolean }) {
  const query = clean(params)
  const every = options?.every
  return useQuery<T>({
    queryKey: ["owner", path, query],
    queryFn: async () => (await api.get<T>(path, { params: query })).data,
    placeholderData: keepPreviousData,
    refetchInterval: typeof every === "function" ? (query) => every(query.state.data) : every,
    enabled: options?.enabled,
  })
}

export interface Page<T> {
  data: T[]
  /** Where the chart list puts its rows */
  items?: T[]
  total?: number
  /** Where the organization pages put the total */
  meta?: { total: number }
}

/** A list that the server pages. A changed filter starts at the first page again. */
export function useOwnerList<T>(
  path: string,
  params: Params = {},
  { pageSize = 25, offsetName = "offset", ...options }: { pageSize?: number; offsetName?: string; every?: number | ((page?: Page<T>) => number | false); enabled?: boolean } = {},
) {
  const filters = JSON.stringify(clean(params))
  const [position, setPosition] = useState({ filters, page: 1 })
  const page = position.filters === filters ? position.page : 1
  const query = useOwnerData<Page<T>>(path, { ...params, limit: pageSize, [offsetName]: (page - 1) * pageSize }, options)
  return {
    ...query,
    rows: query.data?.items ?? query.data?.data,
    total: query.data?.total ?? query.data?.meta?.total ?? 0,
    page,
    pageSize,
    onPage: (next: number) => setPosition({ filters, page: next }),
  }
}

/** What went wrong, in the words of the backend if it sent any. */
export function errorText(error: unknown, fallback = "That did not work. Please try again.") {
  const data = (error as { response?: { data?: { message?: unknown; detail?: unknown } } })?.response?.data
  if (typeof data?.message === "string") return data.message
  if (typeof data?.detail === "string") return data.detail
  if (Array.isArray(data?.detail) && typeof data.detail[0]?.msg === "string") return data.detail[0].msg
  return fallback
}

/** A change made with a button: says what happened and reloads the page's numbers. */
export function useOwnerAction<Input = void, Output = unknown>(
  run: (input: Input) => Promise<Output>,
  { done, onDone }: { done: string | ((output: Output, input: Input) => string); onDone?: (output: Output, input: Input) => void },
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: (output, input) => {
      toast.success(typeof done === "string" ? done : done(output, input))
      queryClient.invalidateQueries({ queryKey: ["owner"] })
      onDone?.(output, input)
    },
    onError: (error) => toast.error(errorText(error)),
  })
}

/** The open tab lives in the address (?tab=…), so links and the back button work. */
export function useTab<T extends string>(tabs: readonly T[]): [T, (tab: T) => void] {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const wanted = searchParams.get("tab") as T | null
  const tab = wanted && tabs.includes(wanted) ? wanted : tabs[0]
  return [tab, (next) => router.replace(next === tabs[0] ? pathname : `${pathname}?tab=${next}`, { scroll: false })]
}

/** Waits until someone stops typing. */
export function useDebounced<T>(value: T, delay = 300): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}
