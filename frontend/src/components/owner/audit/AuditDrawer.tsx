"use client"

import { dateTime, words } from "../format"
import { Details, Drawer, DrawerSection } from "../ui"

type Values = Record<string, unknown> | null
export interface AuditEvent {
  id: string; action: string; area: string; status: "success" | "failure"; organization: string | null
  user_name: string | null; user_email: string | null; ip_address: string | null; resource_type: string | null; resource_id: string | null
  details: Values; old_value: Values; new_value: Values; created_at: string
}

const show = (value: unknown) =>
  value == null || value === "" ? "—" : typeof value === "boolean" ? (value ? "Yes" : "No") : typeof value === "object" ? JSON.stringify(value) : String(value)
const pairs = (values: Values): [string, string][] => Object.entries(values ?? {}).map(([key, value]) => [words(key), show(value)])

export function AuditDrawer({ event: e, onClose }: { event: AuditEvent; onClose: () => void }) {
  const changed = [...new Set([...Object.keys(e.old_value ?? {}), ...Object.keys(e.new_value ?? {})])]
  return (
    <Drawer open onClose={onClose} title={words(e.action)} description={dateTime(e.created_at)}>
      <DrawerSection title="Entry">
        <Details items={[
          ["Result", e.status === "failure" ? "Failed" : "Worked"],
          ["Person", e.user_name || e.user_email || "System"],
          ["Email", e.user_email],
          ["Organization", e.organization ?? "Platform"],
          ["IP address", e.ip_address],
          ["Item", e.resource_type && words(e.resource_type)],
          ["Item ID", e.resource_id],
        ]} />
      </DrawerSection>
      {changed.length > 0 && (
        <DrawerSection title="What changed">
          <Details items={changed.map((key) => [words(key), `${show(e.old_value?.[key])} → ${show(e.new_value?.[key])}`])} />
        </DrawerSection>
      )}
      {!!e.details && Object.keys(e.details).length > 0 && <DrawerSection title="More details"><Details items={pairs(e.details)} /></DrawerSection>}
    </Drawer>
  )
}
