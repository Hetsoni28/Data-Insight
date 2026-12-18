"use client";

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "framer-motion"
import ReactMarkdown from "react-markdown"
import { ArrowUp, Check, Copy, Maximize2, Minimize2, RotateCcw, Square, X } from "lucide-react"
import { AIService } from "@/lib/ai.service"
import { cn } from "@/lib/utils"

type Msg = { role: "ai" | "user"; text: string; failed?: boolean }

const SUGGESTIONS = [
  { title: "Explain my MRR", hint: "What's driving revenue this month" },
  { title: "Show recent audits", hint: "The latest admin actions" },
  { title: "Which organizations are most active?", hint: "Usage across tenants" },
  { title: "What features are underused?", hint: "Where adoption is low" },
]

const EASE = [0.22, 1, 0.36, 1] as const

/**
 * The owner's AI copilot: a drawer on the right of the dashboard.
 * Answers stream in as they're written, the conversation is kept as one saved chat,
 * and an answer can be stopped, copied or retried.
 */
export function ExecutiveAIPanel() {
  const [open, setOpen] = useState(false)
  const [wide, setWide] = useState(false)
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false) // waiting for or receiving an answer
  const [waiting, setWaiting] = useState(false) // sent, no words back yet
  const sessionId = useRef<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)

  // Opened from the "Ask AI Assistant" button on the dashboard
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener("toggle-executive-ai", show)
    return () => window.removeEventListener("toggle-executive-ai", show)
  }, [])

  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => boxRef.current?.focus(), 250)
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    window.addEventListener("keydown", onKey)
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey) }
  }, [open])

  // Keep the newest words in view while an answer streams in
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: busy ? "auto" : "smooth" })
  }, [messages, waiting, busy])

  // The box grows with the text, up to six lines
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  const send = useCallback(async (text: string, past: Msg[]) => {
    const question = text.trim()
    if (!question || busy) return
    const history = past
      .filter((m) => !m.failed && m.text)
      .map((m) => ({ role: m.role === "ai" ? ("assistant" as const) : ("user" as const), content: m.text }))

    setMessages([...past, { role: "user", text: question }, { role: "ai", text: "" }])
    setInput("")
    setBusy(true)
    setWaiting(true)
    const controller = new AbortController()
    abort.current = controller

    const patchLast = (fn: (m: Msg) => Msg) =>
      setMessages((prev) => {
        const next = [...prev]
        next[next.length - 1] = fn(next[next.length - 1])
        return next
      })

    await AIService.ownerChatStream(
      question,
      history,
      "gemini",
      (chunk) => { setWaiting(false); patchLast((m) => ({ ...m, text: m.text + chunk })) },
      () => {
        setWaiting(false)
        setBusy(false)
        // Stopped before any words came back
        patchLast((m) => (m.text ? m : { ...m, text: "_Stopped._" }))
      },
      (err) => {
        setWaiting(false)
        setBusy(false)
        const reason = err instanceof Error && err.message && !/failed to fetch|network/i.test(err.message)
          ? err.message
          : "The copilot couldn't be reached. Check your connection and try again."
        patchLast(() => ({ role: "ai", text: reason, failed: true }))
      },
      { sessionId: sessionId.current, onSession: (id) => { sessionId.current = id }, signal: controller.signal },
    )
  }, [busy])

  const stop = () => abort.current?.abort()

  const retry = () => {
    // Ask the last question again, without the failed answer
    const lastUser = [...messages].reverse().findIndex((m) => m.role === "user")
    if (lastUser < 0) return
    const at = messages.length - 1 - lastUser
    send(messages[at].text, messages.slice(0, at))
  }

  const newChat = () => {
    stop()
    sessionId.current = null
    setMessages([])
    setInput("")
    boxRef.current?.focus()
  }

  const empty = messages.length === 0

  // Drawn at the top of the page, so the dashboard's own layers (like the top bar) can't cover it
  return createPortal(
    <>
      {/* Launcher */}
      <AnimatePresence>
        {!open && (
          <motion.button
            type="button"
            onClick={() => setOpen(true)}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="group fixed bottom-6 right-6 z-[90] flex items-center gap-2.5 rounded-full border border-white/10 bg-[#111418] py-2 pl-2 pr-4 text-sm font-semibold text-white shadow-[0_12px_32px_-12px_rgba(0,0,0,0.6)] transition-colors hover:bg-[#1a1e24] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon.svg" alt="" className="h-5 w-5" />
            </span>
            Ask Copilot
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          <>
            {/* Dim the page on small screens, where the drawer covers most of it */}
            <motion.div
              aria-hidden
              className="fixed inset-0 z-[149] bg-slate-950/30 backdrop-blur-[2px] lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <motion.aside
              role="dialog"
              aria-label="Executive Copilot"
              className={cn(
                "fixed inset-y-0 right-0 z-[150] flex w-full flex-col border-l border-slate-200 bg-white shadow-[-24px_0_60px_-30px_rgba(15,23,42,0.35)] dark:border-white/10 dark:bg-[#0d0f12]",
                wide ? "sm:w-[720px]" : "sm:w-[440px]",
              )}
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.45, ease: EASE }}
            >
              {/* Header */}
              <header className="flex items-center gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-white/[0.06]">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#111418]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icon.svg" alt="" className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[15px] font-semibold text-slate-900 dark:text-white">Executive Copilot</h2>
                  <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Reads your platform data
                  </p>
                </div>
                <div className="flex items-center gap-0.5">
                  <IconButton label="New chat" onClick={newChat} disabled={empty}><RotateCcw className="h-4 w-4" /></IconButton>
                  <IconButton label={wide ? "Make narrower" : "Make wider"} onClick={() => setWide(!wide)} className="hidden sm:inline-flex">
                    {wide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </IconButton>
                  <IconButton label="Close" onClick={() => setOpen(false)}><X className="h-4 w-4" /></IconButton>
                </div>
              </header>

              {/* Conversation */}
              <div ref={listRef} className="flex-1 overflow-y-auto px-5 py-6">
                {empty ? (
                  <div className="flex min-h-full flex-col justify-center">
                    <h3 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">What would you like to know?</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                      Ask about revenue, organizations, usage or recent activity. Answers come from your platform&apos;s live numbers.
                    </p>
                    <div className={cn("mt-6 grid gap-2.5", wide && "sm:grid-cols-2")}>
                      {SUGGESTIONS.map((s, i) => (
                        <motion.button
                          key={s.title}
                          type="button"
                          onClick={() => send(s.title, [])}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.1 + i * 0.05, duration: 0.4, ease: EASE }}
                          className="group rounded-xl border border-slate-200 px-4 py-3 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-white/10 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-500/5"
                        >
                          <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">{s.title}</span>
                          <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{s.hint}</span>
                        </motion.button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {messages.map((m, i) => {
                      const last = i === messages.length - 1
                      return m.role === "user" ? (
                        <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex justify-end">
                          <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#111418] px-4 py-2.5 text-sm leading-relaxed text-white dark:bg-white/10">
                            {m.text}
                          </p>
                        </motion.div>
                      ) : (
                        <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="group flex gap-3">
                          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111418]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/icon.svg" alt="" className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            {last && waiting ? (
                              <Thinking />
                            ) : (
                              <div
                                className={cn(
                                  "prose prose-sm max-w-none text-slate-700 dark:prose-invert dark:text-slate-200",
                                  "prose-p:my-2 prose-headings:mb-2 prose-headings:mt-4 prose-headings:text-slate-900 prose-ul:my-2 prose-li:my-0.5",
                                  "prose-strong:text-slate-900 dark:prose-strong:text-white prose-code:rounded prose-code:bg-slate-100 prose-code:px-1 prose-code:before:content-none prose-code:after:content-none dark:prose-code:bg-white/10",
                                  "[&_table]:block [&_table]:overflow-x-auto [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
                                  m.failed && "text-rose-600 dark:text-rose-400",
                                )}
                              >
                                <ReactMarkdown>{m.text}</ReactMarkdown>
                                {last && busy && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-emerald-500 align-middle" />}
                              </div>
                            )}
                            {!(last && busy) && m.text && (
                              <div className="mt-2 flex gap-1">
                                {m.failed ? (
                                  <button type="button" onClick={retry} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5">
                                    <RotateCcw className="h-3.5 w-3.5" /> Try again
                                  </button>
                                ) : (
                                  <CopyButton text={m.text} />
                                )}
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Composer */}
              <div className="border-t border-slate-200/80 p-4 dark:border-white/[0.06]">
                <form
                  onSubmit={(e) => { e.preventDefault(); send(input, messages) }}
                  className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white p-2 pl-4 transition-colors focus-within:border-emerald-400 focus-within:ring-4 focus-within:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <textarea
                    ref={boxRef}
                    rows={1}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault()
                        send(input, messages)
                      }
                    }}
                    placeholder="Ask about revenue, organizations, usage…"
                    aria-label="Message the copilot"
                    data-own-focus
                    className="max-h-40 min-h-[40px] flex-1 resize-none border-0 bg-transparent p-0 py-2 text-sm text-slate-900 shadow-none outline-none ring-0 placeholder:text-slate-400 focus:outline-none focus:ring-0 dark:text-white"
                  />
                  {busy ? (
                    <button type="button" onClick={stop} aria-label="Stop the answer" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white transition-colors hover:bg-slate-700 dark:bg-white dark:text-slate-900">
                      <Square className="h-3.5 w-3.5 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!input.trim()}
                      aria-label="Send"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white transition-colors hover:bg-emerald-700 disabled:bg-slate-100 disabled:text-slate-400 dark:disabled:bg-white/5 dark:disabled:text-slate-500"
                    >
                      <ArrowUp className="h-4.5 w-4.5" />
                    </button>
                  )}
                </form>
                <p className="mt-2 px-1 text-[11px] text-slate-400">
                  <kbd className="font-sans font-medium text-slate-500">Enter</kbd> to send · <kbd className="font-sans font-medium text-slate-500">Shift + Enter</kbd> for a new line
                </p>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>,
    document.body,
  )
}

function IconButton({ label, onClick, disabled, className, children }: { label: string; onClick: () => void; disabled?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-40 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white",
        className,
      )}
    >
      {children}
    </button>
  )
}

function Thinking() {
  return (
    <div className="flex h-6 items-center gap-1" aria-label="Thinking">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="h-1.5 w-1.5 rounded-full bg-slate-400"
          animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
          transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }).catch(() => {}) }}
      className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-500 opacity-0 transition-opacity hover:bg-slate-100 hover:text-slate-800 focus:opacity-100 group-hover:opacity-100 dark:hover:bg-white/5 dark:hover:text-white"
    >
      {done ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? "Copied" : "Copy"}
    </button>
  )
}
