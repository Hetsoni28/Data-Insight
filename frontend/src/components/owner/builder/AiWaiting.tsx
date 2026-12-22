import { useHome } from "../access"
import { Loading, OwnerPage, PageLink, Panel } from "../ui"

export function AiWaiting({ name }: { name: string }) {
  const home = useHome()
  return (
    <OwnerPage title={name} description={<PageLink href={`${home}/builder`}>All dashboards</PageLink>}>
      <Panel title="AI is choosing the charts" description="They appear here by themselves. You can leave this page and come back."><Loading rows={6} /></Panel>
    </OwnerPage>
  )
}
