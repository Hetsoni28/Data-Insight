"use client"

import { useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import api from "@/lib/api"
import { AIService } from "@/lib/ai.service"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { errorText } from "../data"

export interface Message { role: "user" | "assistant"; content: string; failed?: boolean }

/** One conversation with the assistant: new, or a saved one that is loaded first. */
export function useOwnerChat(savedId?: string) {
  const queryClient = useQueryClient()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const session = useRef(savedId)
  const abort = useRef<AbortController | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(!!savedId)
  const [problem, setProblem] = useState<string | null>(null)
  const [answering, setAnswering] = useState(false)

  useEffect(() => {
    if (!savedId) return
    let left = false
    api.get<Message[]>(`/owner/ai/chat/sessions/${savedId}`)
      .then(({ data }) => { if (!left) setMessages(data.map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.content }))) })
      .catch((error) => { if (!left) setProblem(errorText(error, "This chat could not be loaded.")) })
      .finally(() => { if (!left) setLoading(false) })
    return () => { left = true }
  }, [savedId])

  // Leaving the page stops an answer that is still coming in
  useEffect(() => () => abort.current?.abort(), [])

  const send = async (question: string, files: File[]) => {
    if (answering) return
    // Earlier messages go along, so follow-up questions make sense
    const history = messages.filter((m) => m.content && !m.failed).slice(-10).map(({ role, content }) => ({ role, content }))
    const change = (fn: (last: Message) => Message) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])])
    const finish = () => {
      setAnswering(false)
      abort.current = null
      queryClient.invalidateQueries({ queryKey: ["owner", "/owner/ai/chat/sessions"] })
    }
    setMessages((all) => [...all, { role: "user", content: question }, { role: "assistant", content: "" }])
    setAnswering(true)
    abort.current = new AbortController()
    await AIService.ownerChatStream(
      question, history, "gemini",
      (text) => change((last) => ({ ...last, content: last.content + text })),
      () => { finish(); change((last) => (last.content ? last : { ...last, content: "Stopped.", failed: true })) },
      (error) => {
        finish()
        const own = error instanceof Error && error.message && !/failed to fetch|network/i.test(error.message)
        change((last) => ({ ...last, failed: true, content: own ? error.message : "The AI service did not answer. Check your connection and try again." }))
      },
      { sessionId: session.current, onSession: (id) => { session.current = id }, signal: abort.current.signal, files, workspaceId: workspace?.id },
    )
  }

  return { messages, loading, problem, answering, send, stop: () => abort.current?.abort() }
}
