"use client"

import { useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { AIService, type ArtifactData } from "@/lib/ai.service"
import { errorText } from "../data"

export interface TeamMessage {
  role: "user" | "assistant"
  content: string
  artifact?: ArtifactData | null
  /** What the assistant is doing before the first words come */
  status?: string
  failed?: boolean
}

/**
 * One conversation about the data: new, or a saved one that is loaded first. The first question
 * saves it, and `onSaved` gets its id.
 */
export function useTeamChat({ savedId, datasetId, onSaved }: { savedId?: string; datasetId: string; onSaved: (id: string) => void }) {
  const queryClient = useQueryClient()
  const session = useRef(savedId)
  const abort = useRef<AbortController | null>(null)
  const [messages, setMessages] = useState<TeamMessage[]>([])
  const [loading, setLoading] = useState(!!savedId)
  const [problem, setProblem] = useState<string | null>(null)
  const [answering, setAnswering] = useState(false)

  useEffect(() => {
    // The chat that was just saved by its first question is already on the screen
    if (!savedId || savedId === session.current && messages.length) return
    session.current = savedId
    let left = false
    AIService.getSession(savedId)
      .then((chat) => {
        if (!left) setMessages((chat.messages ?? []).map((m) => ({ role: m.role, content: m.content, artifact: m.artifact_data })))
      })
      .catch((error) => { if (!left) setProblem(errorText(error, "This chat could not be loaded.")) })
      .finally(() => { if (!left) setLoading(false) })
    return () => { left = true }
    // Only a different saved chat loads again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedId])

  // Leaving the page stops an answer that is still coming in
  useEffect(() => () => abort.current?.abort(), [])

  const send = async (question: string, earlier = messages) => {
    if (answering) return
    setAnswering(true)
    const history = earlier.filter((m) => m.content && !m.failed).slice(-10).map(({ role, content }) => ({ role, content }))
    const change = (fn: (last: TeamMessage) => TeamMessage) =>
      setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])])
    setMessages([...earlier.filter((m) => !m.failed), { role: "user", content: question }, { role: "assistant", content: "", status: "Reading your question" }])

    if (!session.current) {
      try {
        const chat = await AIService.createSession({
          title: question.length > 60 ? `${question.slice(0, 60)}…` : question,
          dataset_id: datasetId || undefined,
        })
        session.current = chat.id
        onSaved(chat.id)
      } catch {
        // Still answered, only not saved
      }
    }

    const finish = () => {
      setAnswering(false)
      abort.current = null
      queryClient.invalidateQueries({ queryKey: ["owner", "/ai/sessions"] })
    }
    abort.current = new AbortController()
    await AIService.copilotChatStream(
      question, datasetId || null, history, "groq",
      (text) => change((last) => ({ ...last, content: last.content + text, status: undefined })),
      () => {
        finish()
        change((last) => (last.content || last.artifact ? { ...last, status: undefined } : { ...last, status: undefined, content: "Stopped.", failed: true }))
      },
      (error) => {
        finish()
        const own = error instanceof Error && error.message && !/failed to fetch|network/i.test(error.message)
        change((last) => ({
          ...last, status: undefined, failed: true,
          content: own ? error.message : "The AI service did not answer. Check your connection and try again.",
        }))
      },
      session.current,
      (artifact) => change((last) => ({ ...last, artifact })),
      (status) => change((last) => ({ ...last, status })),
      abort.current.signal,
    )
  }

  /** Asks the question of a failed answer again */
  const retry = () => {
    const question = messages[messages.length - 2]
    if (question?.role === "user") void send(question.content, messages.slice(0, -2))
  }

  return { messages, loading, problem, answering, send, retry, stop: () => abort.current?.abort() }
}
