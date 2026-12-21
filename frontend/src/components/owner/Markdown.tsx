import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

/** Text with headings, lists and tables, as AI and the dashboards write it. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose prose-sm max-w-none wrap-break-word dark:prose-invert prose-headings:text-base prose-table:block prose-table:overflow-x-auto">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  )
}
