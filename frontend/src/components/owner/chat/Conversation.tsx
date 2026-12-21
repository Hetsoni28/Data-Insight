"use client"

import { useEffect, useRef } from "react"
import { Markdown } from "../Markdown"
import { Loading } from "../ui"
import { Composer } from "./Composer"
import { useOwnerChat, type Message } from "./useOwnerChat"

// The assistant sees organizations, plans, revenue, AI use of 30 days and the newest events
const QUESTIONS = [
  "Which organizations bring in the most revenue?",
  "Which organizations are switched off?",
  "What did AI cost in the last 30 days?",
  "What happened on the platform most recently?",
]

export function Conversation({ savedId }: { savedId?: string }) {
  const chat = useOwnerChat(savedId)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { if (chat.messages.length) end.current?.scrollIntoView({ block: "end" }) }, [chat.messages])
  return (
    <section aria-label="Chat" className="flex h-[calc(100dvh-14rem)] min-h-96 min-w-0 flex-col border border-border bg-card">
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite" aria-busy={chat.answering}>
        <div className="mx-auto max-w-3xl space-y-6">
          {chat.loading ? <Loading rows={6} /> : chat.problem ? <p role="alert" className="text-sm">{chat.problem}</p> : !chat.messages.length ? (
            <div>
              <h2 className="text-base font-semibold text-foreground">Ask about your platform</h2>
              <p className="mt-1 max-w-prose text-sm text-muted-foreground">
                The assistant knows your organizations, their plans and revenue, the AI use of the last 30 days and the newest events in the audit log. It cannot change anything.
              </p>
              <ul className="mt-5 divide-y divide-border border-y border-border text-sm">
                {QUESTIONS.map((question) => (
                  <li key={question}>
                    <button type="button" onClick={() => chat.send(question, [])} className="w-full px-1 py-3 text-left text-foreground outline-none hover:bg-muted/50 focus-visible:bg-muted">{question}</button>
                  </li>
                ))}
              </ul>
            </div>
          ) : chat.messages.map((message, index) => <Bubble key={index} message={message} />)}
          <div ref={end} />
        </div>
      </div>
      <Composer disabled={chat.loading || !!chat.problem} answering={chat.answering} onSend={chat.send} onStop={chat.stop} />
    </section>
  )
}

function Bubble({ message: { role, content, failed } }: { message: Message }) {
  if (role === "user") return <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap wrap-break-word bg-muted px-4 py-2.5 text-sm text-foreground dark:bg-white/10">{content}</p>
  if (!content) return <p className="animate-pulse text-sm text-muted-foreground motion-reduce:animate-none">Looking at your numbers…</p>
  if (failed) return <p className="text-sm text-red-700 dark:text-red-400">{content}</p>
  return <Markdown>{content}</Markdown>
}
