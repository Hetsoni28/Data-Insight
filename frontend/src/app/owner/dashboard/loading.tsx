/** Shown for all owner pages while they load: the same frame that the page has. */
export default function Loading() {
  return (
    <div aria-busy="true" className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <span className="sr-only">Loading</span>
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse bg-muted motion-reduce:animate-none" />
        <div className="h-4 w-80 max-w-full animate-pulse bg-muted motion-reduce:animate-none" />
      </div>
      <div className="h-24 animate-pulse border border-border bg-card motion-reduce:animate-none" />
      <div className="h-96 animate-pulse border border-border bg-card motion-reduce:animate-none" />
    </div>
  )
}
