"use client"

import { TimeChart } from "@/components/owner/charts"
import { useOwnerData } from "@/components/owner/data"
import { number } from "@/components/owner/format"
import { Notice, OwnerPage, Panel, RefreshButton, StatStrip } from "@/components/owner/ui"
import { Deliveries } from "@/components/owner/webhooks/Deliveries"
import { WebhooksTable, type Webhook } from "@/components/owner/webhooks/WebhooksTable"

interface Webhooks { data: Webhook[]; daily: { date: string; delivered: number; failed: number }[] }

export default function WebhooksPage() {
  const { data, error, refetch } = useOwnerData<Webhooks>("/owner/integrations/webhooks")
  const rows = data?.data
  const failed = rows?.reduce((sum, w) => sum + w.failed_30d, 0)
  return (
    <OwnerPage
      title="Webhooks" description="Addresses of customers' own systems, and the messages sent to them."
      actions={<RefreshButton />}
    >
      <Notice>The product does not send webhooks yet, so addresses that are saved here get no messages.</Notice>
      <StatStrip
        loading={!data} error={!data && error} onRetry={refetch}
        stats={[
          { label: "Webhooks that are on", value: number(rows?.filter((w) => w.is_active).length), note: rows && `of ${number(rows.length)}` },
          { label: "Sent, 30 days", value: number(rows?.reduce((sum, w) => sum + w.deliveries_30d, 0)) },
          { label: "Failed, 30 days", value: number(failed), tone: failed ? "warn" : undefined },
        ]}
      />
      <Panel title="Messages per day">
        <TimeChart
          label="Webhook messages per day" x="date" kind="stacked" data={data?.daily} error={error} onRetry={refetch}
          series={[{ key: "delivered", name: "Arrived" }, { key: "failed", name: "Failed" }]} empty="Nothing was sent in the last 30 days."
        />
      </Panel>
      <WebhooksTable rows={rows} error={error} onRetry={refetch} />
      <Deliveries />
    </OwnerPage>
  )
}
