"use client"

import { useEffect, useState } from "react"
import { LifeBuoy, Loader2 } from "lucide-react"
import { endSupportAccess, getSupportAccess, type SupportAccess } from "@/lib/supportAccess"

/** Shown on every page while the platform owner uses a customer's account. */
export function SupportAccessBanner() {
  const [access, setAccess] = useState<SupportAccess | null>(null)
  const [minutesLeft, setMinutesLeft] = useState(0)
  const [ending, setEnding] = useState(false)

  useEffect(() => {
    const current = getSupportAccess()
    setAccess(current)
    if (!current) return
    const update = () => {
      const left = Math.ceil((new Date(current.expiresAt).getTime() - Date.now()) / 60000)
      setMinutesLeft(Math.max(0, left))
      if (left <= 0) void endSupportAccess() // the server has ended it too
    }
    update()
    const timer = window.setInterval(update, 30000)
    return () => window.clearInterval(timer)
  }, [])

  if (!access) return null

  const leave = () => {
    setEnding(true)
    void endSupportAccess()
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-amber-500 px-4 py-2 text-sm text-amber-950"
    >
      <LifeBuoy className="h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">Support access:</span> you are using the account of{" "}
        <span className="font-semibold">{access.name || access.email}</span>
        {access.name ? ` (${access.email})` : ""}. Everything is logged. Ends in {minutesLeft} min.
      </p>
      <button
        type="button"
        onClick={leave}
        disabled={ending}
        className="inline-flex items-center gap-1.5 rounded-md bg-amber-950 px-3 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900 disabled:opacity-70"
      >
        {ending && <Loader2 className="h-3 w-3 animate-spin" />}
        Return to my account
      </button>
    </div>
  )
}
