"use client"

import { useId, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight } from "lucide-react"
import { useHome } from "../access"
import { PrimaryButton, TextInput } from "../ui"

/** A question in plain words. It opens the AI chat, which asks it about all datasets of the workspace. */
export function AskBox({ workspace }: { workspace?: string }) {
  const home = useHome()
  const router = useRouter()
  const id = useId()
  const [question, setQuestion] = useState("")
  const ask = (event: React.FormEvent) => {
    event.preventDefault()
    const q = question.trim()
    if (q) router.push(`${home}/ai?q=${encodeURIComponent(q)}`)
  }
  return (
    <form onSubmit={ask} className="border border-border bg-card px-4 py-4">
      <label htmlFor={id} className="block text-base font-semibold text-foreground">Ask about your data</label>
      <p className="mt-0.5 text-pretty text-sm text-muted-foreground">
        {workspace ? `About the datasets in ${workspace}, in plain words.` : "About your datasets, in plain words."} Each answer can show how it was worked out.
      </p>
      <div className="mt-3 flex gap-2">
        <TextInput
          id={id} value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500}
          placeholder="For example: which region sold the most last month?" className="min-w-0 flex-1"
        />
        <PrimaryButton type="submit" disabled={!question.trim()}>
          Ask<ArrowRight aria-hidden />
        </PrimaryButton>
      </div>
    </form>
  )
}
