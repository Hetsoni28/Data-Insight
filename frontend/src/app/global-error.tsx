"use client"

import "./globals.css"
import { ErrorPage } from "@/components/errors/ErrorPage"

// Shown when the root layout itself fails, so it brings its own html and body
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <ErrorPage {...props} />
      </body>
    </html>
  )
}
