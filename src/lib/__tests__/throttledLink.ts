/**
 * throttledLink.ts - relays behind one slow phone link, for the catch-up tests
 * (catchUpThrottled.test.ts) and the timing estimate (catchUpTiming.sim.test.ts).
 *
 * Installed as the global WebSocket, under the real nostr-tools pool and the
 * real relay.ts, on a fake clock. What it models, because the catch-up's
 * trouble on a phone came from exactly this (owner's chain, 2026-11-29):
 *
 * | Part | Model |
 * |---|---|
 * | the link | `bytesPerSec` shared evenly by the sockets with something to send (as TCP shares a link), plus `latencyMs` each way; each socket's frames land in the order they were sent, so a frame waits behind everything queued before it on its own socket |
 * | a REQ | the relay answers at once: every matching event, newest first, at most 500 per REQ (or the filter's `limit`), then EOSE, all queued on the link |
 * | a CLOSE | changes nothing already queued: an abandoned page still downloads |
 * | a COUNT | answered after `countMs`, queued behind whatever the link already carries |
 *
 * Every REQ, CLOSE and COUNT is logged with the time, so a test can say
 * which pages were abandoned (CLOSE before their EOSE landed) and which
 * asked for the newest page again.
 */

export interface RelayModel {
  events: Array<{ id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; sig: string }>
  /** Answers no COUNT (CLOSED: unsupported) while this is above 0, counting down per COUNT. */
  countFails?: number
  /** Never answers anything. */
  silent?: boolean
  /**
   * Answers a page (a REQ with `until`, no `since`, no `ids`) by sending
   * events one at a time every `everyMs`, forever, never an EOSE: its own
   * moves in order (`forged: false`), or copies of them with made-up ids
   * and signatures (`forged: true`). `none: true` sends nothing to a page at
   * all, while `chatterMs` keeps the socket busy with NOTICEs.
   */
  pageTrickle?: { everyMs: number; forged?: boolean; none?: boolean }
  /** Sends a NOTICE this often while the socket is open: other traffic on the socket. */
  chatterMs?: number
}

export interface LinkLog {
  at: number
  url: string
  type: 'REQ' | 'CLOSE' | 'COUNT' | 'EOSE-landed' | 'COUNT-landed'
  sub: string
  filters?: Array<Record<string, unknown>>
  /** Events this REQ was answered with. */
  sent?: number
}

export interface Link {
  bytesPerSec: number
  latencyMs: number
  countMs: number
  relays: Map<string, RelayModel>
  log: LinkLog[]
  /** Bytes put on the link so far. */
  bytes: number
  reset: () => void
}

type Ev = RelayModel['events'][number]

function matches(f: Record<string, unknown>, e: Ev): boolean {
  if (Array.isArray(f.kinds) && !f.kinds.includes(e.kind)) return false
  if (Array.isArray(f.authors) && !f.authors.includes(e.pubkey)) return false
  if (Array.isArray(f.ids) && !f.ids.includes(e.id)) return false
  if (typeof f.since === 'number' && e.created_at < f.since) return false
  if (typeof f.until === 'number' && e.created_at > f.until) return false
  for (const [k, v] of Object.entries(f)) if (k.startsWith('#') && !e.tags.some((t) => t[0] === k.slice(1) && (v as string[]).includes(t[1]))) return false
  return true
}

/** Newest first, as nostrdb answers; the same second by id. */
export function newestFirst(events: Ev[]): Ev[] {
  return events.slice().sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1))
}

/** Install the link as the global WebSocket. Relays not in `relays` accept a socket and answer every REQ with nothing. */
export function installLink(opts: { bytesPerSec: number; latencyMs?: number; countMs?: number }): Link {
  const link: Link = {
    bytesPerSec: opts.bytesPerSec,
    latencyMs: opts.latencyMs ?? 80,
    countMs: opts.countMs ?? 500,
    relays: new Map(),
    log: [],
    bytes: 0,
    reset: () => { link.log.length = 0; link.bytes = 0 },
  }
  /** Each socket's frames not yet landed, in order: when each is on its way (sent plus latency), and the bytes left of it. */
  interface Frame { at: number; left: number; land: () => void }
  const queues = new Map<object, Frame[]>()
  const TICK_MS = 10
  let ticking = false
  /** One tick of the link: its bytes shared evenly among the sockets whose next frame is on its way, any share one leaves handed to the rest. */
  const tick = (): void => {
    ticking = false
    const now = Date.now()
    let budget = (link.bytesPerSec * TICK_MS) / 1000
    for (;;) {
      const active = [...queues.values()].filter((q) => q.length > 0 && q[0].at <= now)
      if (active.length === 0 || budget <= 0.5) break
      const share = budget / active.length
      for (const q of active) {
        let mine = share
        while (mine > 0 && q.length > 0 && q[0].at <= now) {
          const f = q[0]
          const take = Math.min(mine, f.left)
          f.left -= take
          mine -= take
          budget -= take
          if (f.left <= 0) { q.shift(); f.land() }
        }
      }
    }
    for (const [k, q] of queues) if (q.length === 0) queues.delete(k)
    if (queues.size > 0) { ticking = true; setTimeout(tick, TICK_MS) }
  }
  /** Sorted copies, by relay. */
  const sorted = new WeakMap<Ev[], Ev[]>()
  const sortedOf = (m: RelayModel): Ev[] => {
    let s = sorted.get(m.events)
    if (!s) { s = newestFirst(m.events); sorted.set(m.events, s) }
    return s
  }

  class LinkSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readyState = 0
    url: string
    onopen?: (() => void) | null
    onclose?: ((e: { code: number; reason: string }) => void) | null
    onerror?: (() => void) | null
    onmessage?: ((e: { data: string }) => void) | null
    private listeners = new Map<string, Array<(e: unknown) => void>>()
    private trickles = new Map<string, ReturnType<typeof setInterval>>()
    private chatter: ReturnType<typeof setInterval> | null = null
    constructor(url: string | URL) {
      this.url = String(url)
      setTimeout(() => {
        if (this.readyState !== 0) return
        this.readyState = 1
        this.onopen?.()
        const m = link.relays.get(this.url)
        if (m?.chatterMs) this.chatter = setInterval(() => this.queue(JSON.stringify(['NOTICE', 'busy'])), m.chatterMs)
      }, link.latencyMs * 2)
    }
    addEventListener(type: string, fn: (e: unknown) => void): void {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn])
    }
    removeEventListener(type: string, fn: (e: unknown) => void): void {
      this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn))
    }
    private emit(type: string, e: unknown): void {
      for (const fn of this.listeners.get(type) ?? []) fn(e)
    }
    /** A frame onto the link: it lands once every frame queued before it on this socket has, and its own bytes have passed. */
    private queue(data: string, after = 0, landed?: () => void): void {
      link.bytes += data.length
      let q = queues.get(this)
      if (!q) { q = []; queues.set(this, q) }
      q.push({
        at: Date.now() + link.latencyMs + after,
        left: data.length,
        land: () => {
          if (this.readyState !== 1) return
          landed?.()
          const e = { data }
          this.onmessage?.(e)
          this.emit('message', e)
        },
      })
      if (!ticking) { ticking = true; setTimeout(tick, TICK_MS) }
    }
    send(raw: string): void {
      if (this.readyState !== 1) throw new Error('not open')
      const msg = JSON.parse(raw) as unknown[]
      const url = this.url
      const model = link.relays.get(url) ?? link.relays.get(url.replace(/\/$/, ''))
      // The relay hears it after the uplink's latency.
      setTimeout(() => {
        if (this.readyState !== 1) return
        if (model?.silent) return
        const sub = String(msg[1])
        if (msg[0] === 'REQ') {
          const filters = msg.slice(2) as Array<Record<string, unknown>>
          const cap = Math.min(500, ...filters.map((f) => (typeof f.limit === 'number' ? f.limit : Infinity)))
          const out = model ? sortedOf(model).filter((e) => filters.some((f) => matches(f, e))).slice(0, cap) : []
          const ping = filters.some((f) => f.limit === 0)
          const trickle = model?.pageTrickle
          if (trickle && filters.some((f) => f.until !== undefined && f.since === undefined && f.ids === undefined)) {
            link.log.push({ at: Date.now(), url, type: 'REQ', sub, filters, sent: Infinity })
            if (trickle.none) return
            const all = model ? sortedOf(model).filter((e) => filters.some((f) => matches(f, e))) : []
            let i = 0
            this.trickles.set(sub, setInterval(() => {
              const real = all[i % Math.max(1, all.length)]
              i++
              if (!real) return
              const hex = (n: number): string => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('')
              const e = trickle.forged ? { ...real, id: hex(64), sig: hex(128) } : real
              this.queue(JSON.stringify(['EVENT', sub, e]))
            }, trickle.everyMs))
            return
          }
          if (!ping) link.log.push({ at: Date.now(), url, type: 'REQ', sub, filters, sent: out.length })
          // Written at once: the relay is fast, the phone's link is not.
          for (const e of out) this.queue(JSON.stringify(['EVENT', sub, e]))
          this.queue(JSON.stringify(['EOSE', sub]), 0, ping ? undefined : () => link.log.push({ at: Date.now(), url, type: 'EOSE-landed', sub }))
        } else if (msg[0] === 'CLOSE') {
          link.log.push({ at: Date.now(), url, type: 'CLOSE', sub })
          const t = this.trickles.get(sub)
          if (t) { clearInterval(t); this.trickles.delete(sub) }
        } else if (msg[0] === 'COUNT') {
          link.log.push({ at: Date.now(), url, type: 'COUNT', sub, filters: msg.slice(2) as Array<Record<string, unknown>> })
          if (model && (model.countFails ?? 0) > 0) {
            model.countFails!--
            this.queue(JSON.stringify(['CLOSED', sub, 'error: count failed']), link.countMs)
            return
          }
          const filters = msg.slice(2) as Array<Record<string, unknown>>
          const n = model ? model.events.filter((e) => filters.some((f) => matches(f, e))).length : 0
          this.queue(JSON.stringify(['COUNT', sub, { count: n }]), link.countMs, () => link.log.push({ at: Date.now(), url, type: 'COUNT-landed', sub }))
        } else if (msg[0] === 'AUTH') {
          this.queue(JSON.stringify(['OK', (msg[1] as { id: string }).id, true, '']))
        } else if (msg[0] === 'EVENT') {
          this.queue(JSON.stringify(['OK', (msg[1] as { id: string }).id, true, '']))
        }
      }, link.latencyMs)
    }
    close(): void {
      if (this.readyState === 3) return
      this.readyState = 3
      queues.delete(this)
      for (const t of this.trickles.values()) clearInterval(t)
      this.trickles.clear()
      if (this.chatter) clearInterval(this.chatter)
      const e = { code: 1000, reason: '' }
      this.onclose?.(e)
      this.emit('close', e)
    }
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = LinkSocket
  return link
}

/**
 * The REQs a log shows closed before their EOSE landed: abandoned while still
 * downloading. Subscription ids repeat on a new socket, so each CLOSE is
 * matched to the latest REQ of that id on that relay before it.
 */
export function abandoned(log: LinkLog[]): LinkLog[] {
  const open = new Map<string, { req: LinkLog; eosed: boolean }>()
  const out: LinkLog[] = []
  for (const l of log) {
    const key = `${l.url} ${l.sub}`
    if (l.type === 'REQ') open.set(key, { req: l, eosed: false })
    else if (l.type === 'EOSE-landed') { const o = open.get(key); if (o) o.eosed = true }
    else if (l.type === 'CLOSE') {
      const o = open.get(key)
      if (o && !o.eosed && (o.req.sent ?? 0) > 0) out.push(o.req)
      open.delete(key)
    }
  }
  return out
}

/** Chain REQs that ask for the newest page with more than `upTo` events: no `until`, no `ids`, and a `#e`. */
export function newestPageAsks(log: LinkLog[], upTo: number): LinkLog[] {
  return log.filter((l) => l.type === 'REQ' && (l.filters ?? []).some((f) => f['#e'] !== undefined && f.until === undefined && f.ids === undefined && (typeof f.limit !== 'number' || f.limit > upTo)))
}
