"use client"

import { useState } from "react"
import api from "@/lib/api"
import type { Tenant } from "@/lib/tenant.service"
import { errorText } from "../data"
import { Field, Panel, PrimaryButton, Status, TextInput } from "../ui"
import { useQueryClient } from "@tanstack/react-query"

interface Check { status: "verified" | "failed"; message: string; domain: string; record: { type?: string; name?: string; value?: string } | string }

/** Your own address for Data Insight, proven with a DNS record */
export function OwnDomain({ organization }: { organization: Tenant }) {
  const queryClient = useQueryClient()
  const [domain, setDomain] = useState(organization.custom_domain ?? "")
  const [check, setCheck] = useState<Check | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const verified = organization.custom_domain_status === "verified" && organization.custom_domain === domain.trim().toLowerCase()

  const run = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const { data } = await api.post<Check>("/tenant-settings/advanced/verify-domain", { domain: domain.trim() })
      setCheck(data)
      if (data.status === "verified") queryClient.invalidateQueries({ queryKey: ["owner"] })
    } catch (e) {
      setProblem(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const record = check && typeof check.record === "object" ? check.record : null

  return (
    <Panel title="Own domain" description="People of your organization can open Data Insight at your own address, with your colour.">
      <form className="max-w-md space-y-4" onSubmit={(e) => { e.preventDefault(); if (domain.trim()) run() }}>
        <Field label="Domain" hint="For example: data.yourcompany.com">
          {(id) => <TextInput id={id} value={domain} placeholder="data.yourcompany.com" onChange={(e) => { setDomain(e.target.value); setCheck(null) }} />}
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <PrimaryButton type="submit" disabled={!domain.trim() || busy}>{busy ? "Checking…" : "Check domain"}</PrimaryButton>
          {verified && !check && <Status tone="good">Verified</Status>}
          {check && <Status tone={check.status === "verified" ? "good" : "warn"}>{check.status === "verified" ? "Verified" : "Not found yet"}</Status>}
        </div>
      </form>
      {problem && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">{problem}</p>}
      {check && check.status !== "verified" && (
        <div className="mt-4 space-y-2 text-sm">
          <p className="text-muted-foreground">{check.message}</p>
          {record ? (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 bg-muted p-3 font-mono text-xs text-foreground">
              <dt className="text-muted-foreground">Type</dt><dd>{record.type ?? "TXT"}</dd>
              <dt className="text-muted-foreground">Name</dt><dd className="break-all">{record.name}</dd>
              <dt className="text-muted-foreground">Value</dt><dd className="break-all">{record.value}</dd>
            </dl>
          ) : <code className="block break-all bg-muted p-3 font-mono text-xs text-foreground">{String(check.record)}</code>}
        </div>
      )}
    </Panel>
  )
}
