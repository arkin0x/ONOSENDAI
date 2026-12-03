/**
 * taskStats.ts: for the diagnostics (lib/diag.ts), how long the work that
 * runs after an IndexedDB answer, or after the thread is handed back
 * (hopStage yieldTask), takes, and whose it was.
 *
 * A long frame's script is named by where its handler was written, not by
 * what the handler runs: most IndexedDB reads in the app resolve through one
 * onsuccess (lib/idb.ts request), and every yieldTask through one port
 * handler, so the owner's phone diag of 2026-11-22 could say only that "an
 * IndexedDB answer" took 229 to 270 ms while walking, and "a yielded task" up
 * to 372 ms. Here each is told by a label: the database and store a read was
 * made in, or what yielded. Labelled: every read through request(), and the
 * stop snapshot's read (hyperspace/snapshotRecord.ts); the other hand-written
 * onsuccess handlers are not, so a long IndexedDB answer with no label here
 * is one of those. Each frame from a relay of the app's own pool is labelled
 * too, by the shape of the subscription it answers (relayFrameLabel).
 *
 * The time runs from the handler to the first of: the next labelled handler
 * starting (the task before it has ended), or the next task (a message to
 * ourselves). It takes in the awaiting code that runs in the same task. It is
 * an upper bound: a rendered frame or another unlabelled task the browser
 * runs before that message is counted too. Nothing is measured until a
 * capture asks (countTasks).
 */

export interface TaskStat { n: number; ms: number; max: number }

let stats: Map<string, TaskStat> | null = null

/** Start counting, and get the window's counts with `take` (each take starts a fresh window). */
export function countTasks(): { take: () => Map<string, TaskStat> } {
  stats ??= new Map()
  return { take: () => { const out = stats ?? new Map(); stats = new Map(); return out } }
}

/** Whether a capture counts now: the callers skip their timing otherwise. */
export function countingTasks(): boolean {
  return stats !== null
}

function record(label: string, ms: number): void {
  if (!stats) return
  let s = stats.get(label)
  if (!s) { s = { n: 0, ms: 0, max: 0 }; stats.set(label, s) }
  s.n++
  s.ms += ms
  if (ms > s.max) s.max = ms
}

/**
 * Time the rest of this task from now, under `label`: called first thing in
 * a handler, it covers the handler and what its promise's awaiters run.
 * `since`: from that moment instead (performance.now()), taken before the
 * handler had to do something to learn its label, such as reading a worker's
 * message, whose copy is made on this thread when it is first read.
 */
export function timeRestOfTask(label: string, since?: number): void {
  if (!stats || typeof MessageChannel === 'undefined') return
  const t0 = since ?? performance.now()
  // The one still open ended when this handler began: its task is over.
  closeOpen(t0)
  try {
    const ch = new MessageChannel()
    const mine = { label, t0, ch }
    open = mine
    ch.port1.onmessage = () => { if (open === mine) closeOpen(performance.now()) }
    ch.port2.postMessage(0)
  } catch { /* no channel: nothing timed */ }
}

/** The measurement still running: one at a time, so none overlaps another. */
let open: { label: string; t0: number; ch: MessageChannel } | null = null

function closeOpen(now: number): void {
  const o = open
  if (!o) return
  open = null
  try { o.ch.port1.close() } catch { /* closed */ }
  record(o.label, now - o.t0)
}

/** The label of an IndexedDB request: its database and store (and index), names the app chose. */
export function idbLabel(req: IDBRequest): string {
  try {
    const src = req.source as IDBObjectStore | IDBIndex | null
    const os = src && 'objectStore' in src ? src.objectStore : (src as IDBObjectStore | null)
    const store = src && 'objectStore' in src ? `${src.objectStore.name}.${src.name}` : os?.name ?? '?'
    return `idb:${os?.transaction?.db.name ?? req.transaction?.db.name ?? '?'}.${store}`
  } catch {
    return 'idb:?'
  }
}

/** What a relay frame's label is told from: the socket's open subscriptions, as nostr-tools keeps them. */
interface OpenSubsLike { get(id: string): { filters?: unknown; label?: unknown } | undefined }

/** The shape of a subscription's filters, worked out once per subscription (every EVENT frame of it asks). */
const shapes = new WeakMap<object, string>()

/**
 * A filter's shape, never its values: the kinds (up to three, then how many),
 * how many authors and ids, each tag and how many values, the limit, and
 * whether it has a since or until. Filters of one subscription are joined by
 * `_`. In the characters a diagnostics label keeps (diagCore safeLabel).
 */
export function filterShape(filters: unknown): string {
  const list = Array.isArray(filters) ? filters : [filters]
  return list.map((f) => {
    if (!f || typeof f !== 'object') return '?'
    const parts: string[] = []
    for (const [key, value] of Object.entries(f as Record<string, unknown>)) {
      const n = Array.isArray(value) ? value.length : 0
      if (key === 'kinds' && Array.isArray(value)) parts.unshift(`k${value.slice(0, 3).join('.')}${n > 3 ? `.n${n}` : ''}`)
      else if (key === 'authors') parts.push(`a${n}`)
      else if (key === 'ids') parts.push(`i${n}`)
      else if (key.startsWith('#')) parts.push(`${key}${n}`)
      else if (key === 'limit') parts.push(`l${String(value)}`)
      else if (key === 'since') parts.push('s')
      else if (key === 'until') parts.push('u')
      else if (key === 'search') parts.push('q')
    }
    return parts.join('-') || 'all'
  }).join('_')
}

/** A relay frame's type and subscription id, read from its head without parsing the rest. */
const FRAME_HEAD = /^\["([A-Z]+)",\s*"([^"]{0,80})"/

/**
 * The label of a relay frame, for a diagnostics capture: its type, then for
 * an EVENT, EOSE or CLOSED the shape of the subscription it answers (and the
 * subscription's own label, where it was given one), as
 * `relay:EOSE:k30078-a1-#d3-l500`. The owner's phone diag of 2026-12-03 could
 * say only that a relay frame's handler (DOMWebSocket.onmessage) took 730 to
 * 1431 ms while he walked: whatever that frame's answer let run.
 */
export function relayFrameLabel(data: unknown, subs: OpenSubsLike | undefined): string {
  if (typeof data !== 'string') return 'relay:binary'
  const head = FRAME_HEAD.exec(data.slice(0, 120))
  if (!head) {
    const type = /^\["([A-Z]+)"/.exec(data.slice(0, 16))
    return `relay:${type ? type[1] : '?'}`
  }
  const [, type, id] = head
  if (type !== 'EVENT' && type !== 'EOSE' && type !== 'CLOSED') return `relay:${type}`
  const sub = subs?.get(id)
  if (!sub) return `relay:${type}:gone`
  let shape = shapes.get(sub)
  if (shape === undefined) {
    const own = typeof sub.label === 'string' && sub.label ? `${sub.label}.` : ''
    shape = own + filterShape(sub.filters)
    shapes.set(sub, shape)
  }
  return `relay:${type}:${shape}`
}
