"use client"

import { ProviderPanel, type Provider } from "@/components/owner/ai/ProviderPanel"
import { useOwnerData } from "@/components/owner/data"
import { Loading, OwnerPage, Panel, Problem, RefreshButton } from "@/components/owner/ui"

interface Setup { providers: Provider[]; order: { work: string; providers: string[] }[] }

export default function AiProvidersPage() {
  const { data, error, refetch } = useOwnerData<Setup>("/owner/ai/providers")
  return (
    <OwnerPage
      title="AI providers"
      description="The AI services this server uses. Keys and models are set in the server's settings, not here. Numbers are from the last 30 days."
      actions={<RefreshButton />}
    >
      {!data ? (
        <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>
      ) : (
        <>
          <Panel title="Who answers first" description="If a provider does not answer, the next one takes over." flush>
            <ul className="divide-y divide-border text-sm">
              {data.order.map((line) => (
                <li key={line.work} className="grid gap-1 px-4 py-3 sm:grid-cols-2">
                  <span className="text-muted-foreground">{line.work}</span>
                  <span className="font-medium text-foreground">{line.providers.length ? line.providers.join(", then ") : "No provider is set up"}</span>
                </li>
              ))}
            </ul>
          </Panel>
          {data.providers.map((provider) => <ProviderPanel key={provider.id} provider={provider} />)}
        </>
      )}
    </OwnerPage>
  )
}
