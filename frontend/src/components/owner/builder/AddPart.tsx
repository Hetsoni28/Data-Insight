import { Plus } from "lucide-react"
import { Panel } from "../ui"
import { NEW_PARTS } from "./parts"

export function AddPart({ onAdd }: { onAdd: (type: string) => void }) {
  return (
    <Panel title="Add a part" description="It appears under the others. Drag it by its title to move it." flush>
      <ul className="divide-y divide-border text-sm">
        {NEW_PARTS.map((part) => (
          <li key={part.type}>
            <button type="button" onClick={() => onAdd(part.type)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted dark:hover:bg-white/5">
              <span className="min-w-0"><span className="block font-medium text-foreground">{part.title}</span><span className="block text-muted-foreground">{part.help}</span></span>
              <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
