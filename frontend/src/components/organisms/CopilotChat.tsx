"use client";

import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp, BarChart3, Check, ChevronRight, Code2, Database, Edit2, LineChart as LineChartIcon,
  MessageSquare, PieChart as PieChartIcon, Plus, Sparkles, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis,
} from "recharts";
import { Logo } from "@/components/atoms/Logo";
import { Button } from "@/components/ui/button";
import {
  AIService, type ArtifactData, type ChatMessageItem, type ChatSessionItem, type SuggestionItem,
} from "@/lib/ai.service";
import { BRAND_CHART_COLORS, chartColor } from "@/lib/chartColors";
import { cn } from "@/lib/utils";

// ─── Answers with a chart or key figures ─────────────────────────────────────
const AXIS_TICK = { fontSize: 11, fill: "#64748b" };
const TOOLTIP_STYLE = {
  borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 12, boxShadow: "0 4px 12px rgb(0 0 0 / 0.08)",
};

function KeyFigures({ metrics }: { metrics: { label?: string; value?: string | number }[] }) {
  if (!metrics.length) return null;
  return (
    <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
      {metrics.map((m, i) => (
        <div key={i} className="rounded-xl border border-emerald-500/20 bg-emerald-50/60 dark:bg-emerald-500/5 px-3 py-2.5">
          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate">{m.label || "Value"}</div>
          <div className="mt-0.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white">{m.value ?? "–"}</div>
        </div>
      ))}
    </div>
  );
}

const ArtifactView = memo(function ArtifactView({ artifact }: { artifact: ArtifactData | null | undefined }) {
  const [showQuery, setShowQuery] = useState(false);
  if (!artifact) return null;

  const metrics = artifact.kpi_metrics ?? [];
  const query = artifact.sql ? (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setShowQuery((v) => !v)}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-emerald-600 transition-colors"
      >
        <Code2 className="w-3 h-3" /> {showQuery ? "Hide query" : "Show query"}
      </button>
      {showQuery && (
        <pre className="mt-1.5 p-3 rounded-lg bg-slate-900 text-emerald-300 text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap">
          {artifact.sql}
        </pre>
      )}
    </div>
  ) : null;

  if (artifact.type === "kpi") {
    return (
      <>
        <KeyFigures metrics={metrics} />
        {query}
      </>
    );
  }
  if (artifact.type !== "chart") return null;

  const chartType = (artifact.chart_type || "bar").toLowerCase();
  const xKey = artifact.x_key || "name";
  const yKey = artifact.y_key || "value";
  const data = (artifact.data || []).map((row) => ({
    name: String(row[xKey] ?? ""),
    value: Number(row[yKey]) || 0,
  }));
  if (!data.length) return query;

  const Icon = chartType === "line" || chartType === "area" ? LineChartIcon : chartType === "pie" ? PieChartIcon : BarChart3;
  const grid = <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" strokeOpacity={0.6} />;
  const axes = [
    <XAxis key="x" dataKey="name" axisLine={false} tickLine={false} tick={AXIS_TICK} dy={4} />,
    <YAxis key="y" axisLine={false} tickLine={false} tick={AXIS_TICK} width={48} />,
  ];

  return (
    <>
      <KeyFigures metrics={metrics} />
      <div className="mt-3 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-card p-3">
        <div className="flex items-center gap-2 mb-2">
          <Icon className="w-3.5 h-3.5 text-emerald-600" />
          <h4 className="text-xs font-semibold text-slate-800 dark:text-white truncate">{artifact.title || "Result"}</h4>
          {artifact.total_rows != null && artifact.total_rows > data.length && (
            <span className="ml-auto text-[10px] text-slate-400">first {data.length} of {artifact.total_rows}</span>
          )}
        </div>
        <div className="w-full h-56">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === "pie" ? (
              <PieChart>
                <Pie data={data} cx="50%" cy="50%" innerRadius={45} outerRadius={80} paddingAngle={3} dataKey="value" nameKey="name">
                  {data.map((_, i) => <Cell key={i} fill={chartColor(i)} />)}
                </Pie>
                <RechartsTooltip contentStyle={TOOLTIP_STYLE} />
              </PieChart>
            ) : chartType === "line" ? (
              <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                {grid}{axes}
                <RechartsTooltip contentStyle={TOOLTIP_STYLE} />
                <Line type="monotone" dataKey="value" stroke={BRAND_CHART_COLORS[0]} strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            ) : chartType === "area" ? (
              <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                {grid}{axes}
                <RechartsTooltip contentStyle={TOOLTIP_STYLE} />
                <Area type="monotone" dataKey="value" stroke={BRAND_CHART_COLORS[0]} strokeWidth={2} fill={BRAND_CHART_COLORS[0]} fillOpacity={0.15} />
              </AreaChart>
            ) : (
              <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                {grid}{axes}
                <RechartsTooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgb(16 185 129 / 0.06)" }} />
                <Bar dataKey="value" fill={BRAND_CHART_COLORS[0]} radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
      {query}
    </>
  );
});

// ─── One message ─────────────────────────────────────────────────────────────
const markdownComponents = {
  a: ({ href, children }: any) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-emerald-600 dark:text-emerald-400 underline underline-offset-2">
      {children}
    </a>
  ),
  code: ({ inline, children, className }: any) =>
    inline ? (
      <code className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[12px] font-mono">
        {children}
      </code>
    ) : (
      <code className={cn("text-emerald-300 text-[12px] font-mono", className)}>{children}</code>
    ),
  pre: ({ children }: any) => (
    <pre className="my-3 p-3 rounded-lg bg-slate-900 overflow-x-auto text-[12px] leading-relaxed">{children}</pre>
  ),
  strong: ({ children }: any) => <strong className="font-semibold text-slate-900 dark:text-white">{children}</strong>,
  ul: ({ children }: any) => <ul className="my-2 space-y-1 list-disc pl-5 marker:text-emerald-500">{children}</ul>,
  ol: ({ children }: any) => <ol className="my-2 space-y-1 list-decimal pl-5 marker:text-emerald-600">{children}</ol>,
  h1: ({ children }: any) => <h3 className="text-[15px] font-bold text-slate-900 dark:text-white mt-3 mb-1">{children}</h3>,
  h2: ({ children }: any) => <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-3 mb-1">{children}</h3>,
  h3: ({ children }: any) => <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100 mt-2 mb-1">{children}</h4>,
  blockquote: ({ children }: any) => (
    <blockquote className="border-l-2 border-emerald-500 pl-3 my-2 text-slate-500 dark:text-slate-400">{children}</blockquote>
  ),
  table: ({ children }: any) => (
    <div className="my-2 overflow-x-auto"><table className="w-full text-[12px] border-collapse">{children}</table></div>
  ),
  th: ({ children }: any) => <th className="border-b border-slate-200 dark:border-white/10 px-2 py-1 text-left font-semibold">{children}</th>,
  td: ({ children }: any) => <td className="border-b border-slate-100 dark:border-white/5 px-2 py-1">{children}</td>,
  hr: () => <hr className="border-slate-200 dark:border-white/10 my-3" />,
  p: ({ children }: any) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
};

type Message = ChatMessageItem & { failed?: boolean; status?: string };

const ChatMessageBubble = memo(function ChatMessageBubble({ msg, onRetry }: { msg: Message; onRetry?: () => void }) {
  if (msg.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-emerald-600 px-4 py-2.5 text-sm text-white whitespace-pre-wrap shadow-sm">
          {msg.content}
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 h-8 w-8 shrink-0 rounded-full bg-white dark:bg-card border border-emerald-500/20 shadow-sm flex items-center justify-center">
        <Logo size={20} showText={false} href={null} />
      </div>
      <div className="min-w-0 flex-1 text-sm text-slate-700 dark:text-slate-200">
        {msg.failed ? (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/20 px-3 py-2.5 text-rose-700 dark:text-rose-300">
            The answer could not be completed.
            {onRetry && (
              <button type="button" onClick={onRetry} className="ml-2 font-semibold underline underline-offset-2">
                Try again
              </button>
            )}
          </div>
        ) : msg.content ? (
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{msg.content}</ReactMarkdown>
        ) : msg.status || !msg.artifact_data ? (
          <div className="flex items-center gap-1.5 py-2" role="status" aria-label={msg.status || "Thinking"}>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce" />
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:0.15s]" />
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:0.3s]" />
            {msg.status && <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">{msg.status}</span>}
          </div>
        ) : null}
        <ArtifactView artifact={msg.artifact_data} />
      </div>
    </div>
  );
});

// ─── The chat ────────────────────────────────────────────────────────────────
interface CopilotChatProps {
  datasetId?: string | null;
  onDatasetChange?: (datasetId: string) => void;
  /** Datasets the user can pick; the chat itself only offers the ready ones */
  datasets?: Array<{ id: string; name: string; row_count?: number | null; status?: string }>;
  /** Without the list of conversations, e.g. inside a side panel */
  compact?: boolean;
  className?: string;
}

const DEFAULT_SUGGESTIONS: SuggestionItem[] = [
  { title: "Key figures", question: "What are the most important figures in this dataset?" },
  { title: "Trends", question: "How do the values develop over time, and which periods stand out?" },
  { title: "Breakdown", question: "How are the records distributed across the main categories?" },
  { title: "Unusual values", question: "Are there outliers, missing values or inconsistencies?" },
];

export function CopilotChat({
  datasetId: initialDatasetId,
  onDatasetChange,
  datasets = [],
  compact = false,
  className,
}: CopilotChatProps) {
  const [datasetId, setDatasetId] = useState<string | null>(initialDatasetId ?? null);
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>(DEFAULT_SUGGESTIONS);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busyRef = useRef(false);

  const readyDatasets = datasets.filter((d) => !d.status || d.status === "ready");
  const dataset = readyDatasets.find((d) => d.id === datasetId);

  useEffect(() => {
    if (initialDatasetId !== undefined) setDatasetId(initialDatasetId);
  }, [initialDatasetId]);

  const loadSession = useCallback(async (id: string) => {
    try {
      setSessionId(id);
      const session = await AIService.getSession(id);
      setMessages(session.messages || []);
    } catch {
      toast.error("This conversation could not be loaded.");
    }
  }, []);

  /** The conversations about the selected dataset; opens the newest one when asked. */
  const refreshSessions = useCallback(async (openNewest: boolean) => {
    try {
      const list = (await AIService.getSessions(datasetId || undefined))?.sessions || [];
      setSessions(list);
      if (openNewest && list.length > 0) await loadSession(list[0].id);
    } catch {
      setSessions([]);
    }
  }, [datasetId, loadSession]);

  // A different dataset: its own conversations and suggestions
  useEffect(() => {
    setSessionId(null);
    setMessages([]);
    void refreshSessions(!compact);
    setSuggestions(DEFAULT_SUGGESTIONS);
    if (datasetId) {
      AIService.getSuggestions(datasetId)
        .then((s) => s?.length && setSuggestions(s.slice(0, 4)))
        .catch(() => undefined);
    }
  }, [datasetId, compact, refreshSessions]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  const chooseDataset = (id: string) => {
    setDatasetId(id || null);
    onDatasetChange?.(id);
  };

  const startNewChat = () => {
    setSessionId(null);
    setMessages([]);
    setInput("");
    inputRef.current?.focus();
  };

  const renameSession = async (id: string) => {
    const title = editTitle.trim();
    setEditingId(null);
    if (!title) return;
    try {
      const updated = await AIService.updateSession(id, { title });
      setSessions((prev) => prev.map((s) => (s.id === id ? updated : s)));
    } catch {
      toast.error("The conversation could not be renamed.");
    }
  };

  const deleteSession = async (id: string) => {
    if (!window.confirm("Delete this conversation?")) return;
    try {
      await AIService.deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (sessionId === id) startNewChat();
    } catch {
      toast.error("The conversation could not be deleted.");
    }
  };

  const send = async (text?: string) => {
    const question = (text ?? input).trim();
    if (!question || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setInput("");

    // The first question starts a conversation, named after the question
    let activeId = sessionId;
    if (!activeId) {
      try {
        const created = await AIService.createSession({
          title: question.length > 40 ? question.slice(0, 40) + "…" : question,
          dataset_id: datasetId || undefined,
        });
        setSessions((prev) => [created, ...prev]);
        setSessionId(created.id);
        activeId = created.id;
      } catch {
        // Still answered, only not saved
      }
    }

    const history = messages.filter((m) => !m.failed).map((m) => ({ role: m.role, content: m.content }));
    const now = new Date().toISOString();
    setMessages((prev) => [
      ...prev.filter((m) => !m.failed),
      { id: `user-${Date.now()}`, session_id: activeId || "", role: "user", content: question, created_at: now },
      { id: `ai-${Date.now()}`, session_id: activeId || "", role: "assistant", content: "", artifact_data: null, created_at: now },
    ]);

    const updateAnswer = (change: Partial<Message>) =>
      setMessages((prev) => {
        const next = [...prev];
        const last = next.length - 1;
        if (last >= 0 && next[last].role === "assistant") next[last] = { ...next[last], ...change };
        return next;
      });

    let answer = "";
    const finish = () => {
      busyRef.current = false;
      setBusy(false);
      inputRef.current?.focus();
    };
    await AIService.copilotChatStream(
      question,
      datasetId,
      history,
      "groq",
      (chunk) => {
        answer += chunk;
        updateAnswer({ content: answer, status: undefined });
      },
      () => {
        updateAnswer({ status: undefined });
        finish();
        void refreshSessions(false);
      },
      () => {
        updateAnswer({ failed: true, content: question });
        finish();
      },
      activeId,
      (artifact) => updateAnswer({ artifact_data: artifact }),
      (status) => updateAnswer({ status }),
    );
  };

  const retryLast = () => {
    const failed = messages[messages.length - 1];
    if (failed?.failed) {
      setMessages((prev) => prev.slice(0, -2));
      void send(failed.content);
    }
  };

  const datasetPicker = (
    <div className="relative">
      <Database className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <select
        value={datasetId || ""}
        onChange={(e) => chooseDataset(e.target.value)}
        aria-label="Dataset"
        className="w-full text-xs py-2 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-card text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 focus:outline-none"
      >
        <option value="">All datasets</option>
        {readyDatasets.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}{d.row_count ? ` · ${d.row_count.toLocaleString()} rows` : ""}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className={cn("flex h-full min-h-0 w-full gap-4", className)}>
      {/* Conversations */}
      {!compact && (
        <aside className="hidden lg:flex w-72 shrink-0 flex-col rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-card shadow-sm overflow-hidden">
          <div className="p-3 space-y-3 border-b border-slate-100 dark:border-white/10">
            <Button onClick={startNewChat} className="w-full gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
              <Plus className="w-4 h-4" /> New chat
            </Button>
            {datasetPicker}
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {sessions.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-400">No conversations yet.</p>
            ) : (
              sessions.map((s) => {
                const active = s.id === sessionId;
                return (
                  <div
                    key={s.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => editingId !== s.id && loadSession(s.id)}
                    onKeyDown={(e) => e.key === "Enter" && editingId !== s.id && loadSession(s.id)}
                    className={cn(
                      "group flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors",
                      active
                        ? "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 font-medium"
                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5",
                    )}
                  >
                    <MessageSquare className={cn("w-3.5 h-3.5 shrink-0", active ? "text-emerald-600" : "text-slate-400")} />
                    {editingId === s.id ? (
                      <>
                        <input
                          value={editTitle}
                          autoFocus
                          onChange={(e) => setEditTitle(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter") void renameSession(s.id);
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          aria-label="Conversation name"
                          className="min-w-0 flex-1 rounded border border-emerald-500 bg-white dark:bg-card px-1.5 py-0.5 text-xs focus:outline-none"
                        />
                        <button type="button" aria-label="Save name" onClick={(e) => { e.stopPropagation(); void renameSession(s.id); }} className="p-0.5 text-emerald-600">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" aria-label="Cancel" onClick={(e) => { e.stopPropagation(); setEditingId(null); }} className="p-0.5 text-slate-400">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="min-w-0 flex-1 truncate">{s.title}</span>
                        <span className="flex gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button type="button" aria-label="Rename" onClick={(e) => { e.stopPropagation(); setEditingId(s.id); setEditTitle(s.title); }} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white">
                            <Edit2 className="w-3 h-3" />
                          </button>
                          <button type="button" aria-label="Delete" onClick={(e) => { e.stopPropagation(); void deleteSession(s.id); }} className="p-1 text-slate-400 hover:text-rose-600">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </span>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Conversation */}
      <section className="flex min-w-0 flex-1 flex-col rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-card shadow-sm overflow-hidden">
        <header className="flex items-center gap-3 border-b border-slate-100 dark:border-white/10 px-4 py-3">
          {/* On small screens the dataset picker shows the name instead */}
          <div className={cn("min-w-0 flex-1", !compact && "hidden lg:block")}>
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {dataset ? dataset.name : datasetId ? "Dataset" : "All datasets"}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {dataset?.row_count ? `${dataset.row_count.toLocaleString()} rows · ` : ""}Answers come from your data
            </p>
          </div>
          {/* The list of conversations is hidden on small screens */}
          {!compact && <div className="min-w-0 flex-1 lg:hidden">{datasetPicker}</div>}
          <Button variant="outline" size="sm" onClick={startNewChat} className={cn("gap-1", !compact && "lg:hidden")}>
            <Plus className="w-3.5 h-3.5" /> New
          </Button>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-5">
          {messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center text-center">
              <Logo size={44} showText={false} href={null} />
              <h2 className="mt-3 text-lg font-semibold text-slate-900 dark:text-white">Ask a question about your data</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                You get an answer with a chart or key figures, calculated from the dataset itself.
              </p>
              <div className="mt-6 grid w-full grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                {suggestions.map((s, i) => (
                  <button
                    key={i}
                    type="button"
                    disabled={busy}
                    onClick={() => void send(s.question)}
                    className="group flex items-start gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-card p-3 text-xs hover:border-emerald-500/50 hover:bg-emerald-50/50 dark:hover:bg-emerald-500/5 transition-colors"
                  >
                    <Sparkles className="mt-0.5 w-3.5 h-3.5 shrink-0 text-emerald-600" />
                    <span className="flex-1">
                      {s.title && <span className="block font-semibold text-slate-800 dark:text-slate-100">{s.title}</span>}
                      <span className="text-slate-600 dark:text-slate-300">{s.question}</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-300 group-hover:text-emerald-600" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.map((m, i) => (
                <ChatMessageBubble
                  key={m.id || i}
                  msg={m}
                  onRetry={i === messages.length - 1 && m.failed ? retryLast : undefined}
                />
              ))}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); void send(); }}
          className="border-t border-slate-100 dark:border-white/10 p-3"
        >
          <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-card px-3 py-2 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 transition">
            <textarea
              ref={inputRef}
              value={input}
              rows={1}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder="Ask about your data, e.g. “Top 5 regions by revenue as a bar chart”"
              aria-label="Your question"
              className="max-h-40 min-h-[24px] flex-1 resize-none bg-transparent py-1 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
            />
            <Button
              type="submit"
              size="icon"
              disabled={busy || !input.trim()}
              aria-label="Send"
              className="h-8 w-8 shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <ArrowUp className="w-4 h-4" />
            </Button>
          </div>
          <p className="mt-1.5 text-center text-[10px] text-slate-400">Enter to send · Shift + Enter for a new line</p>
        </form>
      </section>
    </div>
  );
}
