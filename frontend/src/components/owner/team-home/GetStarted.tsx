"use client"

import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { useCan, useHome } from "../access"
import { Empty, Panel } from "../ui"

interface Step { title: string; text: string; href: string; action: string }

/**
 * Shown instead of empty charts and lists while a workspace has no dataset yet.
 * Only steps the person may take, each leading to the real page; the order matters, so they are numbered.
 */
export function GetStarted({ workspace, admin }: { workspace?: string; admin: boolean }) {
  const home = useHome()
  const can = useCan()
  const steps: Step[] = [
    ...(can("DATASET_UPLOAD") ? [{
      title: "Upload a dataset", href: `${home}/upload-dataset`, action: "Upload dataset",
      text: "A spreadsheet, CSV, JSON or Parquet file. It is checked for gaps and duplicates as it arrives.",
    }] : []),
    ...(admin ? [{
      title: "Invite your team", href: `${home}/team?tab=invitations`, action: "Invite people",
      text: "Pick each person's role. They join by the email you send, there is no public sign-up.",
    }] : []),
    ...(can("AI_CHAT") ? [{
      title: "Ask about it", href: `${home}/ai`, action: "Open AI Copilot",
      text: "Ask in plain words once the dataset is ready. Each answer can show how it was worked out.",
    }] : []),
  ]
  const where = workspace ? `${workspace} has` : "This workspace has"

  if (!can("DATASET_UPLOAD")) {
    return (
      <Panel title="Get started">
        <Empty title={`${where} no datasets yet`}>
          When someone in your team uploads one, it is listed here and you can ask about it.
        </Empty>
      </Panel>
    )
  }
  return (
    <Panel title="Get started" description={`${where} no datasets yet. These steps take a few minutes.`} flush>
      <ol className="divide-y divide-border">
        {steps.map((step, index) => (
          <li key={step.title} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 py-4 sm:grid-cols-[2rem_minmax(0,1fr)_auto] sm:items-center">
            <span aria-hidden className="grid size-8 place-items-center border border-border text-sm font-semibold tabular-nums text-muted-foreground">
              {index + 1}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{step.title}</p>
              <p className="mt-0.5 text-pretty text-sm text-muted-foreground">{step.text}</p>
            </div>
            <Link
              href={step.href}
              className="col-start-2 inline-flex items-center gap-1.5 justify-self-start py-2 text-sm font-medium text-emerald-700 hover:underline sm:col-start-3 dark:text-emerald-400"
            >
              {step.action}<ArrowRight className="size-4" aria-hidden />
            </Link>
          </li>
        ))}
      </ol>
    </Panel>
  )
}
