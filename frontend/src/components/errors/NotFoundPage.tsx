"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { PrimaryLink, QuietButton } from "@/components/owner/ui"
import { ErrorFrame, Ledger, Squiggle } from "./ErrorFrame"
import { lookUp } from "./routes"

/** An address with no page: what was asked for, which part is wrong, and the closest real page. */
export function NotFoundPage() {
  const pathname = usePathname() ?? "/"
  const router = useRouter()
  const found = lookUp(pathname)
  // Going back only makes sense when this tab came from somewhere
  const [canGoBack, setCanGoBack] = useState(false)
  useEffect(() => setCanGoBack(window.history.length > 1), [])

  const address = (
    <code className="font-mono text-[0.8125rem]">
      {found.good}
      {found.bad ? <Squiggle delay={1.05}>{found.bad}</Squiggle> : null}
      {found.rest}
    </code>
  )

  return (
    <ErrorFrame
      title="There is no page at this address"
      lead="The link may be old, or a letter in the address may be off. Here is what was checked."
      actions={
        <>
          {found.suggestion && <PrimaryLink href={found.suggestion.href}>Open {found.suggestion.label}</PrimaryLink>}
          {found.suggestion ? (
            <QuietButton asChild><Link href={found.home.href}>{found.home.label}</Link></QuietButton>
          ) : (
            <PrimaryLink href={found.home.href}>{found.home.label}</PrimaryLink>
          )}
          {canGoBack && <QuietButton onClick={() => router.back()}><ArrowLeft aria-hidden />Go back</QuietButton>}
        </>
      }
    >
      <Ledger
        caption="How this was worked out"
        lines={[
          { label: "You asked for", value: address },
          { label: "Looked in", value: "Every page of Data Insight" },
          { label: "Found", value: "No page with this address", tone: "bad" },
          {
            label: "Closest page",
            value: found.suggestion ? (
              <Link href={found.suggestion.href} className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
                {found.suggestion.label}
              </Link>
            ) : "None close enough to suggest",
          },
        ]}
      />
    </ErrorFrame>
  )
}
