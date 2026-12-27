/**
 * selfRecordSync.ts - when a private record of your own (lib/selfRecord.ts) is read and written, made once for every
 * such record: the same rules the hidden list, MINING and the starred chunks keep, in one place.
 *
 * LOCAL FIRST. Each thing the record carries keeps living where it always did (its own store, on this device, per
 * identity), and works the same in LOCAL, in the tutorial, without a signer and with no relay at all. The record is
 * made from those stores when it is written (SelfSpec `local`), and what the relay's copy adds is handed back to them
 * (SelfSpec `adopt`), each merging it into its own the way it merges another tab's copy.
 *
 * READING. On load, on every identity switch, when the tab comes back, when LIVE comes on and every READ_EVERY_MS
 * while the tab is shown: every shard is fetched, opened with the record key (one signer decrypt per key per load: a
 * key opened once is kept for the load; one the signer refused is not asked for again), merged, and handed to the
 * stores. A read costs no signature.
 *
 * WRITING, the signer's cost, as the starred chunks' (#951): a remote signer (an extension, a bunker such as Amber)
 * asks for every signature, so nothing is written per action. A change made here is found by comparing the stores'
 * record with the relay's copy as last read:
 *   - a HARD change (a watch, an unwatch, a star, a badge earned) is written QUIET_MS after the last one, so a run
 *     of changes is one write;
 *   - a SOFT change (a sprite seen, a find read from the relay: SectionRule soft) rides along with the next hard one,
 *     or goes after SOFT_MS;
 *   - never two tries within the floor: FLOOR_REMOTE_MS with a signer that asks, FLOOR_LOCAL_MS with a key held here;
 *   - hiding the page writes what is waiting, held to the same floor;
 *   - a read (the tab back, the timer, LIVE on) writes a hard change that waits, never a soft one before its time;
 *   - a signer that said no (a refused signature or encrypt) is not asked again on this load until something hard
 *     changes here.
 * One write is one signature per shard whose content changed (most players have one shard), plus one encrypt only
 * the first time, to wrap a new record key. When more shards are needed, the new ones are sent first and the ones the
 * relay already holds last, so a write cut off halfway leaves the relay with no less than before. A record too large
 * even for MAX_SHARDS leaves out its largest soft sections (finds read from the chain again) rather than stop the rest. Nothing waits on a signer: play goes on, and a signer that takes minutes
 * only delays the write.
 *
 * NEVER WRITTEN: in LOCAL; during a tutorial run; when a relay that was asked did not answer (a record rebuilt from
 * less than the whole would replace the whole); when a shard on it did not open with your signer; with a signer that
 * has no NIP-44; when the relay answered with a copy older than this device's own last write (for a day). After
 * signing, the relays are read again, and if any shard changed meanwhile (another device, during a long prompt)
 * nothing is sent and the sync runs again with the newer copy merged in.
 *
 * THE FIRST TIME. A record with nothing on the relay is "behind" by everything this device already holds, so the
 * first sync after this ships writes what was kept only here until now: nothing found before is lost.
 */

import { create, type UseBoundStore, type StoreApi } from 'zustand'
import { verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { bytesToHex, hexToBytes, type EventTemplate, type NostrEvent } from '../lib/events'
import { kvGet, kvSet } from '../lib/kvStore'
import type { PublishResult } from '../lib/relay'
import {
  SelfTooLarge, canonical, decodeShard, isSoft, mergeSelf, newRecordKey, newestShards, openShard, planShards, sameSelf, sealShard, shardContent, shardTags, shardTemplate,
  type Rules, type SelfRecord,
} from '../lib/selfRecord'

/** A hard change is written this long after the last one. */
export const QUIET_MS = 15_000
/** A soft change alone waits this long. */
export const SOFT_MS = 20 * 60_000
/** The least time between two tries to write, with a signer that asks for each signature. */
export const FLOOR_REMOTE_MS = 5 * 60_000
/** The same with a key held on this device: nobody is asked. */
export const FLOOR_LOCAL_MS = 20_000
/** While the tab is shown, the relay's copy is read again this often (a read costs no signature). */
export const READ_EVERY_MS = 3 * 60_000
/** A read for the tab coming back is not made again sooner than this. */
export const READ_FLOOR_MS = 20_000
/** A write is read back this long after, in case another device wrote over it. */
export const VERIFY_MS = 9_000
/** A read older than this device's own last write is not written over for this long. */
const STALE_PATIENCE_S = 86_400
/** What the player is told when the signer said no. */
const REFUSED = 'Your signer did not sign it, so it is not asked again until you change something.'
/** The furthest past this device's clock an event is dated. */
const MAX_AHEAD_S = 60

/** Signer's self-to-self NIP-44. */
export interface SelfNip44 {
  nip44Encrypt?: (plaintext: string) => Promise<string>
  nip44Decrypt?: (payload: string) => Promise<string>
}

/** What the sync needs from the outside world; one set for every record, replaced in tests. */
export interface SelfDeps {
  self: () => string
  live: () => boolean
  tutorial: (me: string) => boolean
  crypto: () => SelfNip44
  /** Whether the signer asks a person for each signature (an extension, a bunker), as against a key held here. */
  asks: () => boolean
  fetch: (filter: Filter) => Promise<{ events: NostrEvent[]; trouble: boolean }>
  sign: (template: EventTemplate) => Promise<NostrEvent>
  publish: (event: NostrEvent) => Promise<PublishResult>
  /** Milliseconds. */
  now: () => number
  /** This device's small records (the sync's own bookkeeping). */
  get: (key: string) => string | null
  set: (key: string, value: string) => void
  verify: (ev: NostrEvent) => boolean
  /** A lock across the device's tabs, so one tab syncs a record at a time. */
  lock: <T>(name: string, fn: () => Promise<T>) => Promise<T>
}

/** One record: its name, its `d` prefix, its sections, and the stores it is made from and handed back to. */
export interface SelfSpec {
  /** Short, for this device's bookkeeping and the locks. */
  name: string
  /** The shards' `d` prefix, e.g. `onosendai/codex/`. */
  prefix: string
  rules: Rules
  /** What the stores hold for `me` now, as the record's sections. */
  local: (me: string) => SelfRecord
  /** The relay's copy, for the stores to merge into their own. Called only when it adds something. */
  adopt: (me: string, remote: SelfRecord) => void
}

export type SelfStatus = 'idle' | 'syncing' | 'synced' | 'local' | 'unsupported' | 'error'

export interface SelfSyncState { status: SelfStatus; note: string | null }

/** This device's bookkeeping, per record and identity. */
interface Book {
  /** When a write was last tried (ms). */
  triedAt: number
  /** The newest created_at this device wrote. */
  wroteAt: number
  /** Since when only soft changes have waited (ms); 0 when none. */
  softAt: number
}

type Outcome = { wrote: boolean; raced?: boolean }

const offline: SelfDeps = {
  self: () => '',
  live: () => false,
  tutorial: () => false,
  crypto: () => ({}),
  asks: () => true,
  fetch: async () => ({ events: [], trouble: true }),
  sign: async () => { throw new Error('no signer') },
  publish: async () => ({ ok: false, reason: 'not started' }),
  now: () => Date.now(),
  get: (key) => { try { return kvGet(key) } catch { return null } },
  set: (key, value) => { try { kvSet(key, value) } catch { /* full: kept for this page */ } },
  verify: (ev) => verifyEvent({ ...ev } as Parameters<typeof verifyEvent>[0]),
  lock: webLock,
}

let shared: SelfDeps = offline
const syncs: SelfSync[] = []

/** Set the outside world for every record (store/selfRecordLive.ts, tests). Returns the previous deps. */
export function setSelfDeps(next: Partial<SelfDeps> | null): SelfDeps {
  const prev = shared
  shared = next ? { ...offline, ...next } : offline
  return prev
}

/** A Web Lock across the device's tabs, where the browser has them. */
function webLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  return locks?.request ? (locks.request(name, fn) as unknown as Promise<T>) : fn()
}

export interface SelfSync {
  spec: SelfSpec
  use: UseBoundStore<StoreApi<SelfSyncState>>
  /** One sync now, after any running: read, merge, hand back, and write when `write` and something is waiting. */
  sync: (write?: boolean) => Promise<Outcome>
  /** Something changed in a store this record carries: a write is set for when it is due. */
  changed: () => void
  /** The page is going (hidden or unloading): write what waits, held to the floor. */
  hide: () => void
  /** The tab came back, or a timer: a read, no more than once a READ_FLOOR_MS. */
  read: () => void
  /** Another identity on screen. */
  identityChanged: () => void
  /** Tests: forget keys, timers and what was read. */
  reset: () => void
  /** Whether something here is not on the relay yet, and whether any of it is hard. */
  waiting: (me?: string) => 'none' | 'soft' | 'hard'
}

/** One record's sync. */
export function createSelfSync(spec: SelfSpec): SelfSync {
  const use = create<SelfSyncState>(() => ({ status: 'idle', note: null }))
  const tags = shardTags(spec.prefix)
  const FILTER = (me: string): Filter => ({ kinds: [30078], authors: [me], '#d': tags })
  const bookKey = (me: string): string => `onosendai:self-sync:${spec.name}:${me}`

  /** Record keys opened this load, by their wrapped form; those the signer refused. */
  let opened: { me: string; keys: Map<string, Uint8Array>; failed: Set<string>; made: { wrapped: string; key: Uint8Array } | null } = { me: '', keys: new Map(), failed: new Set(), made: null }
  /** The relay's copy as last read, per identity: what a change here is measured against. */
  const lastRemote = new Map<string, SelfRecord>()
  let lastReadAt = 0
  let queue: Promise<unknown> = Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | null = null
  let timerAt = 0
  let verifyTimer: ReturnType<typeof setTimeout> | null = null

  const keysFor = (me: string): typeof opened => {
    if (opened.me !== me) opened = { me, keys: new Map(), failed: new Set(), made: null }
    return opened
  }

  function book(me: string, D: SelfDeps): Book {
    try {
      const v = JSON.parse(D.get(bookKey(me)) ?? 'null') as Partial<Book> | null
      const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0)
      return { triedAt: n(v?.triedAt), wroteAt: n(v?.wroteAt), softAt: n(v?.softAt) }
    } catch { return { triedAt: 0, wroteAt: 0, softAt: 0 } }
  }
  const keepBook = (me: string, D: SelfDeps, b: Book): void => D.set(bookKey(me), JSON.stringify(b))

  const hardOnly = (sec: string): boolean => !isSoft(spec.rules, sec)
  /** The hard sections' text: what a refusal is remembered by. */
  const hardText = (r: SelfRecord): string => canonical(Object.fromEntries(Object.entries(r).filter(([sec]) => hardOnly(sec))))
  /** Per identity, the hard sections as they stood when the signer said no this load. */
  const refused = new Map<string, string>()

  function detail(me: string): { w: 'none' | 'soft' | 'hard'; merged: SelfRecord } {
    const remote = lastRemote.get(me) ?? {}
    let local: SelfRecord
    try { local = spec.local(me) } catch { return { w: 'none', merged: remote } }
    const merged = mergeSelf(spec.rules, remote, local)
    if (sameSelf(merged, remote)) return { w: 'none', merged }
    return { w: sameSelf(merged, remote, hardOnly) ? 'soft' : 'hard', merged }
  }
  function waiting(me = shared.self()): 'none' | 'soft' | 'hard' {
    return me ? detail(me).w : 'none'
  }

  interface Read {
    rec: SelfRecord
    /** Each shard's newest event id, by index. */
    ids: Map<number, string>
    /** Each shard's part as read, by index. */
    parts: Map<number, SelfRecord>
    k: number
    newest: number
    key: { wrapped: string; key: Uint8Array } | null
    why: string | null
    unsupported: boolean
    trouble: boolean
  }

  async function readRemote(me: string, crypto: SelfNip44, D: SelfDeps): Promise<Read> {
    const { events, trouble } = await D.fetch(FILTER(me))
    const shards = newestShards(spec.prefix, events.filter((e) => D.verify(e)), me)
    const out: Read = { rec: {}, ids: new Map(), parts: new Map(), k: 1, newest: 0, key: null, why: null, unsupported: false, trouble }
    const keys = keysFor(me)
    let keyAt = -1
    for (const [i, ev] of shards) {
      out.ids.set(i, ev.id)
      out.newest = Math.max(out.newest, ev.created_at)
      const c = shardContent(ev.content)
      if (!c) return { ...out, why: 'A part of it on the relay is in a form this version does not read.' }
      let rk = keys.keys.get(c.wrapped)
      if (!rk) {
        if (keys.failed.has(c.wrapped) || !crypto.nip44Decrypt) return { ...out, why: 'It did not open with your signer.', unsupported: !crypto.nip44Decrypt }
        try {
          const hex = (await crypto.nip44Decrypt(c.wrapped)).trim().toLowerCase()
          if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('not a record key')
          rk = hexToBytes(hex)
          keys.keys.set(c.wrapped, rk)
        } catch (err) {
          keys.failed.add(c.wrapped)
          return { ...out, why: 'It did not open with your signer.', unsupported: /no NIP-44/i.test(err instanceof Error ? err.message : String(err)) }
        }
      }
      try {
        const got = decodeShard(spec.rules, openShard(c.body, rk))
        out.parts.set(i, got.rec)
        out.rec = mergeSelf(spec.rules, out.rec, got.rec)
        out.k = Math.max(out.k, got.k)
        // The newest shard's key is the one written with from here on.
        if (ev.created_at > keyAt) { keyAt = ev.created_at; out.key = { wrapped: c.wrapped, key: rk } }
      } catch { return { ...out, why: 'A part of it on the relay did not open.' } }
    }
    return out
  }

  const mayWrite = (D: SelfDeps, me: string): boolean => D.self() === me && D.live() && !D.tutorial(me)

  async function syncLocked(D: SelfDeps, me: string, write: boolean, floor: boolean): Promise<Outcome> {
    const none: Outcome = { wrote: false }
    const done = (status: SelfStatus, note: string | null = null): Outcome => { if (D.self() === me) use.setState({ status, note }); return none }
    if (D.self() !== me) return none
    if (!D.live()) return done('local')
    if (D.tutorial(me)) return done('idle')
    const crypto = D.crypto()
    if (!crypto.nip44Decrypt) return done('unsupported', 'Your signer has no NIP-44 encryption, so this stays on this device.')
    use.setState({ status: 'syncing' })
    const quit = (): Outcome => done('idle')
    const remote = await readRemote(me, crypto, D)
    if (D.self() !== me) return none
    lastReadAt = D.now()
    if (remote.unsupported) return done('unsupported', 'Your signer has no NIP-44 encryption, so this stays on this device.')
    if (remote.trouble) return done('error', 'The relay did not answer, so nothing was saved to it this time.')
    if (remote.why) return done('error', remote.why)
    // What the relay adds, to the stores (each merges it into its own).
    let local = spec.local(me)
    if (!sameSelf(mergeSelf(spec.rules, local, remote.rec), local)) {
      try { spec.adopt(me, remote.rec) } catch { /* a store that refused keeps its own; read again next time */ }
      local = spec.local(me)
    }
    lastRemote.set(me, remote.rec)
    const merged = mergeSelf(spec.rules, remote.rec, local)
    if (sameSelf(merged, remote.rec)) return done('synced')
    if (!write || !mayWrite(D, me)) return done('idle')
    const hardNow = hardText(merged)
    if (refused.get(me) === hardNow) return done('error', REFUSED)
    refused.delete(me)
    const b = book(me, D)
    const gap = D.asks() ? FLOOR_REMOTE_MS : FLOOR_LOCAL_MS
    if (floor && b.triedAt > 0 && D.now() - b.triedAt < gap) return done('idle')
    // Only soft changes: they wait their time (or the next hard change), whatever called for the sync. The first
    // write of all (nothing on the relay yet) does not wait: it is what was kept only here.
    if (floor && sameSelf(merged, remote.rec, hardOnly) && remote.ids.size > 0) {
      const since = b.softAt || D.now()
      if (!b.softAt) keepBook(me, D, { ...b, softAt: since })
      if (D.now() - since < SOFT_MS) return done('idle')
    }
    const nowS = Math.floor(D.now() / 1000)
    if (remote.newest > 0 && remote.newest < b.wroteAt && nowS - b.wroteAt < STALE_PATIENCE_S) return done('error', 'The relay answered with an older copy, so it was left as it is for now.')
    let plan: ReturnType<typeof planShards>
    let note: string | null = null
    try { plan = planShards(merged, remote.k) } catch (err) {
      if (!(err instanceof SelfTooLarge)) return done('error', err instanceof Error ? err.message : String(err))
      // Too large even in MAX_SHARDS: the largest soft sections are left out (each device keeps its own), never the rest.
      const soft = Object.keys(merged).filter((sec) => !hardOnly(sec)).sort((x, y) => canonical(merged[y]).length - canonical(merged[x]).length)
      const less: SelfRecord = { ...merged }
      let got: ReturnType<typeof planShards> | null = null
      for (const sec of soft) {
        delete less[sec]
        try { got = planShards(less, remote.k); break } catch (e) { if (!(e instanceof SelfTooLarge)) throw e }
      }
      if (!got) return done('error', err.message)
      plan = got
      note = 'Some of what the CODEX found is kept on each device: there is too much of it to save to the relay.'
    }
    // Only the shards whose content changed: a new watch is one signature.
    const resharded = plan.k !== remote.k
    const changedAll = plan.parts.flatMap((part, i) => (!resharded && remote.ids.has(i) && sameSelf(part, remote.parts.get(i) ?? {}) ? [] : [i]))
    if (changedAll.length === 0) {
      // Nothing to sign, though the record is not all on the relay (soft sections left out for size): not tried again
      // before their time comes round once more.
      keepBook(me, D, { ...b, triedAt: D.now(), softAt: D.now() })
      return done('synced', note)
    }
    // A signer that asks a person: shards changed only by what changes on its own (sprites seen, finds read) go one a
    // write, so a long-time player's many shards are never a run of prompts. The rest go with the next writes.
    const hardShards = changedAll.filter((i) => resharded || !sameSelf(plan.parts[i], remote.parts.get(i) ?? {}, hardOnly))
    const picked = D.asks() && !resharded ? [...hardShards, ...changedAll.filter((i) => !hardShards.includes(i)).slice(0, 1)] : changedAll
    // New shards first, the relay's own last: cut off halfway, the relay holds the old whole and part of the new.
    const changedShards = [...picked.filter((i) => i >= remote.k), ...picked.filter((i) => i < remote.k)]
    keepBook(me, D, { ...book(me, D), triedAt: D.now() })
    const keys = keysFor(me)
    let key = remote.key ?? keys.made
    if (!key) {
      if (!crypto.nip44Encrypt) return done('unsupported', 'Your signer has no NIP-44 encryption, so this stays on this device.')
      const k = newRecordKey()
      let wrapped: string
      try { wrapped = await crypto.nip44Encrypt(bytesToHex(k)) } catch (err) {
        if (D.self() === me) refused.set(me, hardNow)
        return done('error', `${REFUSED} (${err instanceof Error ? err.message : String(err)})`)
      }
      key = { wrapped, key: k }
      keys.keys.set(wrapped, k)
      keys.made = key
    }
    if (!mayWrite(D, me)) return quit()
    const createdAt = remote.newest + 1 > nowS + MAX_AHEAD_S ? nowS : Math.max(nowS, remote.newest + 1)
    const signed: NostrEvent[] = []
    for (const i of changedShards) {
      let ev: NostrEvent
      try { ev = await D.sign(shardTemplate(spec.prefix, i, sealShard(plan.texts[i], key.key, key.wrapped), createdAt)) } catch (err) {
        if (D.self() === me) refused.set(me, hardNow)
        return done('error', `${REFUSED} (${err instanceof Error ? err.message : String(err)})`)
      }
      if (ev.pubkey !== me || !mayWrite(D, me)) return quit()
      signed.push(ev)
    }
    // A signer may take minutes: another device's write meanwhile means read, merge and sign again.
    const again = await D.fetch(FILTER(me))
    if (again.trouble) return done('error', 'The relay did not answer, so nothing was saved to it this time.')
    const now = newestShards(spec.prefix, again.events.filter((e) => D.verify(e)), me)
    const moved = [...new Set([...now.keys(), ...remote.ids.keys()])].some((i) => (now.get(i)?.id ?? null) !== (remote.ids.get(i) ?? null))
    if (moved) return { wrote: false, raced: true }
    if (!mayWrite(D, me)) return quit()
    for (const ev of signed) {
      const res = await D.publish(ev)
      if (!res.ok) return done('error', `It was not saved to the relay (${res.reason}).`)
    }
    // What the relay holds now: its copy, with the shards just written.
    const held = changedShards.reduce((r, i) => mergeSelf(spec.rules, r, plan.parts[i]), remote.rec)
    lastRemote.set(me, held)
    const left = mergeSelf(spec.rules, held, local)
    // Soft changes still waiting (one soft shard a write, with a signer that asks) wait their time again from now.
    const softLeft = !sameSelf(left, held) && sameSelf(left, held, hardOnly)
    keepBook(me, D, { ...book(me, D), wroteAt: Math.max(book(me, D).wroteAt, createdAt), softAt: softLeft ? D.now() : 0 })
    use.setState({ status: 'synced', note })
    return { wrote: true }
  }

  function syncOnce(write: boolean, floor = true): Promise<Outcome> {
    const D = shared
    const me = D.self()
    if (!me) return Promise.resolve({ wrote: false })
    return D.lock(`onosendai:self-sync:${spec.name}:${me}`, () => syncLocked(D, me, write, floor))
  }

  function sync(write = true): Promise<Outcome> {
    const once = (floor = true): Promise<Outcome> => syncOnce(write, floor).catch((err) => {
      use.setState({ status: 'error', note: err instanceof Error ? err.message : String(err) })
      return { wrote: false }
    })
    const run = async (): Promise<Outcome> => {
      let out = await once()
      // A race's retry is the same try: it does not wait for the floor again.
      for (let n = 0; out.raced && n < 2; n++) out = await once(false)
      return out
    }
    const p = queue.then(run, run)
    queue = p.catch(() => undefined)
    return p.then((out) => {
      if (out.wrote) {
        if (verifyTimer) clearTimeout(verifyTimer)
        verifyTimer = setTimeout(() => { verifyTimer = null; void sync(false) }, VERIFY_MS)
      }
      changed()
      return out
    })
  }

  function cancel(): void {
    if (timer) clearTimeout(timer)
    timer = null
    timerAt = 0
  }

  function changed(): void {
    const D = shared
    const me = D.self()
    if (!me || !D.live() || D.tutorial(me)) return
    // Nothing read yet this load: the first read decides (it writes what waits).
    if (!lastRemote.has(me)) return
    const { w, merged } = detail(me)
    if (w === 'none' || refused.get(me) === hardText(merged)) { cancel(); return }
    const now = D.now()
    const gap = D.asks() ? FLOOR_REMOTE_MS : FLOOR_LOCAL_MS
    const b = book(me, D)
    if (w === 'soft' && !b.softAt) D.set(bookKey(me), JSON.stringify({ ...b, softAt: now }))
    const due = Math.max(w === 'hard' ? now + QUIET_MS : (b.softAt || now) + SOFT_MS, b.triedAt + gap)
    if (timer && timerAt <= due) return
    cancel()
    timerAt = due
    timer = setTimeout(() => { timer = null; timerAt = 0; void sync(true) }, due - now)
  }

  function hide(): void {
    const D = shared
    const me = D.self()
    if (!me || !lastRemote.has(me) || waiting(me) === 'none') return
    const gap = D.asks() ? FLOOR_REMOTE_MS : FLOOR_LOCAL_MS
    if (D.now() - book(me, D).triedAt < gap) return
    cancel()
    void sync(true)
  }

  function read(): void {
    if (shared.now() - lastReadAt < READ_FLOOR_MS) return
    void sync(true)
  }

  function identityChanged(): void {
    cancel()
    use.setState({ status: 'idle', note: null })
    lastReadAt = 0
    void sync(true)
  }

  function reset(): void {
    opened = { me: '', keys: new Map(), failed: new Set(), made: null }
    lastRemote.clear()
    refused.clear()
    lastReadAt = 0
    cancel()
    if (verifyTimer) clearTimeout(verifyTimer)
    verifyTimer = null
    queue = Promise.resolve()
    use.setState({ status: 'idle', note: null })
  }

  const s: SelfSync = { spec, use, sync, changed, hide, read, identityChanged, reset, waiting }
  syncs.push(s)
  return s
}

/** Every record made: for the live wiring. */
export const selfSyncs = (): readonly SelfSync[] => syncs

/** For tests: a record's text as it stands, to compare. */
export const selfText = (r: SelfRecord): string => canonical(r)
