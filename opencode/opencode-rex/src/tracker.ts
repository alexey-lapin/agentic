export type TabSpec = {
  label: string
  cwd: string
  command: string[]
  env?: Record<string, string>
}

export type Tabs = {
  open(spec: TabSpec): Promise<string>
  rename(id: string, label: string): Promise<void>
  close(id: string): Promise<void>
  /** Must outlive this process, which may be exiting. */
  closeDetached(id: string): void
}

type Entry = { tab?: string; label: string; timer?: ReturnType<typeof setTimeout>; queue: Promise<void> }

/** Keeps one tab per running task. Rex failures are reported, never thrown at the caller. */
export class Tracker {
  private readonly entries = new Map<string, Entry>()
  private disposed = false

  constructor(
    private readonly tabs: Tabs,
    private readonly closeDelay: number,
    private readonly onError: (error: unknown) => void,
  ) {}

  started(key: string, describe: () => TabSpec | Promise<TabSpec>) {
    if (this.disposed) return
    const entry = this.entries.get(key) ?? { label: "", queue: Promise.resolve() }
    this.entries.set(key, entry)
    clearTimeout(entry.timer)
    return this.enqueue(entry, async () => {
      if (entry.tab) {
        // Resumed work: reuse its tab, unless the user has closed it.
        const reused = await this.tabs.rename(entry.tab, entry.label).then(() => true, () => false)
        if (reused) return
        entry.tab = undefined
      }
      const spec = await describe()
      entry.label = spec.label
      if (this.disposed) return
      const tab = await this.tabs.open(spec)
      if (this.disposed) this.tabs.closeDetached(tab)
      else entry.tab = tab
    })
  }

  finished(key: string, succeeded: boolean) {
    const entry = this.entries.get(key)
    if (!entry || this.disposed) return
    clearTimeout(entry.timer)
    if (succeeded) {
      entry.timer = setTimeout(() => {
        void this.enqueue(entry, async () => {
          const tab = entry.tab
          entry.tab = undefined
          // It is already gone if the user closed it.
          if (tab) await this.tabs.close(tab).catch(() => {})
        })
      }, this.closeDelay)
      return
    }
    return this.enqueue(entry, async () => {
      if (entry.tab) await this.tabs.rename(entry.tab, `✗ ${entry.label}`).catch(() => {})
    })
  }

  dispose() {
    this.disposed = true
    for (const entry of this.entries.values()) {
      clearTimeout(entry.timer)
      if (entry.tab) this.tabs.closeDetached(entry.tab)
    }
    this.entries.clear()
  }

  private enqueue(entry: Entry, work: () => Promise<void>) {
    entry.queue = entry.queue.then(work).catch(this.onError)
    return entry.queue
  }
}
