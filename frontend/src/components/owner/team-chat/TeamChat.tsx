"use client"

import { useEffect, useRef, useState } from "react"
import type { SuggestionItem } from "@/lib/ai.service"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan, useHome } from "../access"
import { Composer } from "../chat/Composer"
import { useOwnerData, type Page } from "../data"
import { Empty, FilterSelect, Loading, Notice, OwnerPage, PageLink, Panel, PrimaryButton } from "../ui"
import { Answer } from "./Answer"
import { TeamChats } from "./TeamChats"
import { useTeamChat } from "./useTeamChat"

const QUESTIONS = [
  "What are the most important figures in this data?",
  "How do the values change over time?",
  "How are the rows spread across the main groups?",
  "Are there unusual or missing values?",
]

function Conversation({ datasetId, savedId, onSaved }: { datasetId: string; savedId?: string; onSaved: (id: string) => void }) {
  const chat = useTeamChat({ savedId, datasetId, onSaved })
  const suggested = useOwnerData<{ suggestions: SuggestionItem[] }>(`/ai/suggestions/${datasetId}`, undefined, { enabled: !!datasetId })
  const questions = suggested.data?.suggestions?.slice(0, 4).map((s) => s.question) ?? QUESTIONS
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { if (chat.messages.length) end.current?.scrollIntoView({ block: "end" }) }, [chat.messages])

  return (
    <section aria-label="Chat" className="flex h-[calc(100dvh-14rem)] min-h-96 min-w-0 flex-col border border-border bg-card">
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite" aria-busy={chat.answering}>
        <div className="mx-auto max-w-3xl space-y-6">
          {chat.loading ? <Loading rows={6} /> : chat.problem ? <p role="alert" className="text-sm">{chat.problem}</p> : !chat.messages.length ? (
            <div>
              <h2 className="text-base font-semibold text-foreground">Ask about your data</h2>
              <p className="mt-1 max-w-prose text-sm text-muted-foreground">
                Answers about your files are worked out from every row, often with a chart or key figures. General questions are answered too. Check important numbers before you share them.
              </p>
              <ul className="mt-5 divide-y divide-border border-y border-border text-sm">
                {questions.map((question) => (
                  <li key={question}>
                    <button type="button" onClick={() => chat.send(question)} className="w-full px-1 py-3 text-left text-foreground outline-none hover:bg-muted/50 focus-visible:bg-muted">{question}</button>
                  </li>
                ))}
              </ul>
            </div>
          ) : chat.messages.map((message, index) => (
            <Answer key={index} message={message} onRetry={index === chat.messages.length - 1 && !chat.answering ? chat.retry : undefined} />
          ))}
          <div ref={end} />
        </div>
      </div>
      <Composer
        attach={false} placeholder="Ask about your data, for example: top 5 regions by revenue"
        disabled={chat.loading || !!chat.problem} answering={chat.answering} onSend={(question) => chat.send(question)} onStop={chat.stop}
      />
    </section>
  )
}

/** The AI chat about the files of the open workspace. The same page for every role that may use it. */
export function TeamChat() {
  const home = useHome()
  const can = useCan()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const list = useOwnerData<Page<{ id: string; name: string; status: string }>>(
    "/tenant-datasets/", { limit: 100, workspace_id: workspace?.id }, { enabled: !!workspace },
  )
  const ready = list.data?.data.filter((d) => d.status === "ready") ?? []
  const [chosen, setChosen] = useState<string | null>(null)
  // The first ready dataset, until the person picks another one or "All datasets"
  const datasetId = chosen !== null && (chosen === "" || ready.some((d) => d.id === chosen)) ? chosen : ready[0]?.id ?? ""
  // A new number starts an empty chat, also if one is open already
  const [chat, setChat] = useState<{ key: string | number; id?: string }>({ key: 0 })

  if (!can("AI_CHAT")) {
    return (
      <OwnerPage title="AI Copilot">
        <Panel><Empty title="Your role does not include the AI chat">Ask an admin of your organization if you need it.</Empty></Panel>
      </OwnerPage>
    )
  }

  return (
    <OwnerPage
      title="AI Copilot"
      description={workspace ? `Questions about the files in ${workspace.name}.` : "Questions about your files."}
      actions={
        <>
          {ready.length > 0 && (
            <FilterSelect
              label="Dataset" value={datasetId} all="All datasets"
              onChange={(id) => { setChosen(id); setChat({ key: Date.now() }) }}
              options={ready.map((d) => ({ value: d.id, label: d.name }))}
            />
          )}
          <PrimaryButton onClick={() => setChat({ key: Date.now() })}>New chat</PrimaryButton>
        </>
      }
    >
      {list.data && !ready.length && (
        <Notice>
          No file in this workspace is ready yet, so answers cannot use your data.{" "}
          {can("DATASET_UPLOAD") ? <PageLink href={`${home}/upload-dataset`}>Upload a file</PageLink> : "Ask your team to upload one."}
        </Notice>
      )}
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <TeamChats
          datasetId={datasetId} open={chat.id}
          onOpen={(id) => setChat({ key: id, id })} onGone={() => setChat({ key: Date.now() })}
        />
        {workspace && !list.data ? (
          <Panel><Loading rows={6} /></Panel>
        ) : (
          <Conversation
            key={`${datasetId}-${chat.key}`} datasetId={datasetId} savedId={chat.id}
            onSaved={(id) => setChat((now) => ({ ...now, id }))}
          />
        )}
      </div>
    </OwnerPage>
  )
}
