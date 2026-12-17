"use client";
import { PageSkeleton } from "@/components/organisms/PageSkeleton"

import dynamic from "next/dynamic";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Database } from "lucide-react";
import api from "@/lib/api";
import { useWorkspaceStore } from "@/store/workspaceStore";
import { Button } from "@/components/ui/button";

const CopilotChat = dynamic(
  () => import("@/components/organisms/CopilotChat").then((m) => m.CopilotChat),
  { ssr: false, loading: () => <ChatLoading /> },
);

function ChatLoading() {
  return (
    <div className="flex-1 overflow-hidden">
      <PageSkeleton variant="chat" label="Opening the AI copilot" />
    </div>
  );
}

interface Dataset {
  id: string;
  name: string;
  status?: string;
  row_count?: number | null;
}

interface AiCopilotPageProps {
  /** Shown in the browser tab, e.g. "Analyst" */
  role: string;
  description: string;
  /** Where members of this role upload a dataset */
  uploadHref: string;
}

/** The AI chat page of every member role. */
export function AiCopilotPage({ role, description, uploadHref }: AiCopilotPageProps) {
  const { activeWs } = useWorkspaceStore();
  const { data: datasets = [], isLoading } = useQuery({
    queryKey: ["copilot-datasets", activeWs?.id],
    queryFn: async () => {
      const res = await api.get("/tenant-datasets");
      return (res.data?.data ?? res.data ?? []) as Dataset[];
    },
    enabled: !!activeWs?.id,
  });
  const ready = datasets.filter((d) => d.status === "ready");
  // The first ready dataset, until the user picks another one
  const [chosen, setChosen] = useState<string | null>(null);
  const datasetId = chosen ?? ready[0]?.id ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 md:p-6">
      <title>{`AI Assistant | ${role} | Data Insight`}</title>
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">AI Data Copilot</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">{description}</p>
      </div>

      {isLoading || !activeWs ? (
        <ChatLoading />
      ) : ready.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 dark:border-white/10 text-center p-8">
          <Database className="h-8 w-8 text-emerald-600" />
          <h2 className="mt-3 font-semibold text-slate-900 dark:text-white">No dataset to ask about yet</h2>
          <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            {datasets.length > 0
              ? "Your datasets are still being processed. The AI Copilot can answer questions as soon as one is ready."
              : "Upload a dataset first. The AI Copilot then answers questions about it with charts and key figures."}
          </p>
          <Button asChild className="mt-4 bg-emerald-600 hover:bg-emerald-700 text-white">
            <Link href={uploadHref}>Upload a dataset</Link>
          </Button>
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <CopilotChat datasets={ready} datasetId={datasetId} onDatasetChange={(id) => setChosen(id || "")} />
        </div>
      )}
    </div>
  );
}
