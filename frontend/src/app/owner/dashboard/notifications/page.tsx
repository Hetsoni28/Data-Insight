"use client"

import { useOwnerData } from "@/components/owner/data"
import { plural } from "@/components/owner/format"
import { NotificationList } from "@/components/owner/notifications/NotificationList"
import { OwnerPage, RefreshButton } from "@/components/owner/ui"

export default function NotificationsPage() {
  const { data } = useOwnerData<{ unread: number }>("/notifications/stats")
  return (
    <OwnerPage title="Notifications" description={data ? (data.unread ? `${plural(data.unread, "message")} not read yet.` : "You have read everything.") : "Messages for you."} actions={<RefreshButton />}>
      <NotificationList />
    </OwnerPage>
  )
}
