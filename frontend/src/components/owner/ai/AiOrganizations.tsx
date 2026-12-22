"use client"

import { DataTable, type Column } from "../DataTable"
import { compact, isUnlimited, money, number } from "../format"
import { Empty, Panel } from "../ui"

export interface OrganizationUsage {
  id: string; name: string; requests: number; tokens: number; cost_usd: number; tokens_this_month: number; monthly_token_limit: number
}

const COLUMNS: Column<OrganizationUsage>[] = [
  { key: "name", header: "Organization", cell: (o) => <span className="font-medium">{o.name}</span>, sort: (o) => o.name },
  { key: "requests", header: "Requests", align: "right", cell: (o) => number(o.requests), sort: (o) => o.requests },
  { key: "tokens", header: "Tokens", align: "right", cell: (o) => compact(o.tokens), sort: (o) => o.tokens, hideBelow: "sm" },
  { key: "cost", header: "Cost", align: "right", cell: (o) => money(o.cost_usd), sort: (o) => o.cost_usd },
  {
    key: "limit", header: "Used of this month's tokens", align: "right", hideBelow: "md",
    cell: (o) => isUnlimited(o.monthly_token_limit, "tokens")
      ? `${compact(o.tokens_this_month)}, no limit`
      : `${compact(o.tokens_this_month)} of ${compact(o.monthly_token_limit)}`,
  },
]

export function AiOrganizations({ rows, error, onRetry }: { rows: OrganizationUsage[] | undefined; error: unknown; onRetry: () => void }) {
  return (
    <Panel title="Organizations" flush>
      <DataTable
        label="AI usage per organization" columns={COLUMNS} rows={rows} pageSize={10} error={error} onRetry={onRetry}
        defaultSort={{ key: "requests", descending: true }} empty={<Empty title="No organization used AI in this period">Choose a longer period to see earlier use.</Empty>}
      />
    </Panel>
  )
}
