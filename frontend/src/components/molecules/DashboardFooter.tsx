/** The slim footer under every dashboard page. */
export function DashboardFooter() {
  return (
    <footer className="shrink-0 border-t border-slate-200/80 px-4 py-3 text-xs text-slate-500 sm:px-6 dark:border-white/10 dark:text-slate-400">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} Data Insight. All rights reserved.</p>
        <p>
          Designed &amp; developed by{" "}
          <a
            href="https://www.hntech.in/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-slate-700 underline-offset-4 hover:text-emerald-700 hover:underline dark:text-slate-300 dark:hover:text-emerald-400"
          >
            HN Tech
          </a>
        </p>
      </div>
    </footer>
  )
}
