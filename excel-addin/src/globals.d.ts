// Globals the add-in uses that no installed type package declares.

/** Office's shared-runtime storage. Missing when the task pane runs in a plain browser. */
declare const OfficeRuntime:
  | {
      storage?: {
        getItem(key: string): Promise<string | null>
        setItem(key: string, value: string): Promise<void>
        removeItem(key: string): Promise<void>
      }
    }
  | undefined
