"use client"

import { ErrorPage } from "@/components/errors/ErrorPage"

export default function Error(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorPage {...props} />
}
