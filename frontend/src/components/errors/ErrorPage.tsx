"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Check, Copy, RotateCcw } from "lucide-react"
import { PrimaryButton, QuietButton } from "@/components/owner/ui"
import { ErrorFrame, Ledger } from "./ErrorFrame"
import { lookUp } from "./routes"

/**
 * A page that broke while it loaded. It says so plainly, gives the reference the server logged
 * (so support can find it), and never shows the raw error to people outside development.
 */
export function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const pathname = usePathname() ?? "/"
  const home = lookUp(pathname).home
  const [copied, setCopied] = useState(false)
  useEffect(() => { console.error(error) }, [error])

  const reference = error.digest
  const copy = async () => {
    if (!reference) return
    try {
      await navigator.clipboard.writeText(reference)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* The reference stays on the screen to copy by hand */ }
  }

  return (
    <ErrorFrame
      title="This page stopped while loading"
      lead={`Something on our side failed. Trying again often works. If it keeps happening, ${reference ? "send the reference below to your admin" : "tell your admin which page it was"}.`}
      actions={
        <>
          <PrimaryButton onClick={reset}><RotateCcw aria-hidden />Try again</PrimaryButton>
          <QuietButton asChild><Link href={home.href}>{home.label}</Link></QuietButton>
          {reference && (
            <QuietButton onClick={copy} aria-live="polite">
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}{copied ? "Copied" : "Copy reference"}
            </QuietButton>
          )}
        </>
      }
    >
      <Ledger
        caption="What happened" tone="bad"
        lines={[
          { label: "Page", value: <code className="font-mono text-[0.8125rem]">{pathname}</code> },
          { label: "Result", value: "It could not be shown", tone: "bad" },
          ...(reference ? [{ label: "Reference", value: <code className="font-mono text-[0.8125rem]">{reference}</code> }] : []),
        ]}
      />
      {process.env.NODE_ENV !== "production" && error.message && (
        <details className="mt-4 border border-border bg-card px-4 py-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Details for developers</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-xs text-foreground">{error.message}</pre>
        </details>
      )}
    </ErrorFrame>
  )
}
