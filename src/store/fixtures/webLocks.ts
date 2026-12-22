/** Web Locks as a browser gives them to several tabs, for tests: `tab()` is one tab's `navigator.locks`, and `close()` is that tab gone. */

interface Held { name: string; mode: LockMode; clientId: string; free: () => void; taken: () => void }

export function webLocks(): { tab: () => { locks: LockManager; close: () => void }; held: () => string[] } {
  let held: Held[] = []
  let waiting: Array<() => boolean> = []
  let tabs = 0
  const next = (): void => { waiting = waiting.filter((go) => !go()) }
  const tab = (): { locks: LockManager; close: () => void } => {
    const clientId = `tab-${++tabs}`
    let open = true
    const request = async (name: string, a: LockOptions | LockGrantedCallback<unknown>, b?: LockGrantedCallback<unknown>): Promise<unknown> => {
      const [options, run] = typeof a === 'function' ? [{} as LockOptions, a] : [a, b!]
      const mode = options.mode ?? 'exclusive'
      const can = (): boolean => held.every((h) => h.name !== name || (h.mode === 'shared' && mode === 'shared'))
      await Promise.resolve()
      if (!open) return new Promise(() => {})
      if (options.steal) for (const h of held.filter((x) => x.name === name)) { held = held.filter((x) => x !== h); h.taken() }
      else if (!can()) {
        if (options.ifAvailable) return run(null)
        await new Promise<void>((resolve) => { waiting.push(() => { if (!open) return true; if (!can()) return false; resolve(); return true }) })
      }
      return new Promise((resolve, reject) => {
        const me: Held = { name, mode, clientId, free: () => {}, taken: () => reject(new DOMException('The lock was stolen.', 'AbortError')) }
        held.push(me)
        void Promise.resolve(run({ name, mode } as Lock)).then((x) => { held = held.filter((h) => h !== me); resolve(x); next() }, reject)
      })
    }
    return {
      locks: { request, query: async () => ({ held: held.map(({ name, mode, clientId: c }) => ({ name, mode, clientId: c })), pending: [] }) } as unknown as LockManager,
      close: () => { open = false; held = held.filter((h) => h.clientId !== clientId); next() },
    }
  }
  return { tab, held: () => held.map((h) => h.name).sort() }
}
