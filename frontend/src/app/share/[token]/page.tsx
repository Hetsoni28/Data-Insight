"use client"

import { use } from "react"
import { SharedReport } from "@/components/share/SharedReport"

export default function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  return <SharedReport token={token} />
}
