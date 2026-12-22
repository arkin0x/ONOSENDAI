/**
 * chainTurns.test.ts - two tabs of one device: one unpinning the rows of earlier chains while the other takes a long
 * chain back (lib/chainStore.ts inTurn). Side by side the long commit found places emptied and failed, more than once.
 * Two copies of the module are the two tabs, over one fake-indexeddb and one stand-in for the browser's locks.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = { get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) } }
})

/** What the database is asked, in order, and what holds a call back before it runs. */
const log = vi.hoisted(() => [] as string[])
const gate = vi.hoisted(() => ({ commit: null as Promise<void> | null, unpin: null as Promise<void> | null, looks: 0 }))
vi.mock('../eventDb/chainRows', async (importOriginal) => {
  const real = await importOriginal<typeof import('../eventDb/chainRows')>()
  return {
    ...real,
    commitChain: async (db: IDBDatabase, c: import('../eventDb/chainRows').ChainCommit) => {
      if (c.rows.length <= real.BATCH_FROM_ROWS) return real.commitChain(db, c)
      log.push('commit'); await gate.commit
      try { return await real.commitChain(db, c) } finally { log.push('committed') }
    },
    retiredRows: async (...x: Parameters<typeof real.retiredRows>) => { const r = await real.retiredRows(...x); gate.looks++; return r },
    unpinRetired: async (...x: Parameters<typeof real.unpinRetired>) => { log.push('unpin'); await gate.unpin; const n = await real.unpinRetired(...x); log.push(`unpinned ${n}`); return n },
  }
})

import type { NostrEvent } from '../events'

const pk = 'a'.repeat(64)
let made = 0
function chainOf(n: number, at: number): NostrEvent[] {
  const out: NostrEvent[] = []
  while (out.length < n) out.push({ id: (++made).toString(16).padStart(64, '0'), pubkey: pk, created_at: at + out.length, kind: 3333, tags: out.length === 0 ? [['A', 'spawn'], ['C', pk]] : [['A', 'hop'], ['e', out[0].id, '', 'genesis'], ['e', out[out.length - 1].id, '', 'previous']], content: '', sig: 'a'.repeat(128) })
  return out
}
const ids = (es: readonly { id: string }[]): string[] => es.map((e) => e.id)
const want = (events: NostrEvent[]) => ({ events, isPublished: () => true, nip01Of: () => 1 as const, held: false, stats: {}, savedAt: 1 })
const door = (): { shut: Promise<void>; open: () => void } => { let open!: () => void; return { shut: new Promise<void>((r) => { open = r }), open } }

/** navigator.locks, as far as this needs it: one holder a name, first come first served, a wait that can be given up. */
function locks(): { request: (name: string, o: { signal?: AbortSignal }, run: () => Promise<unknown>) => Promise<unknown> } {
  const last = new Map<string, Promise<unknown>>()
  return {
    request: (name, o, run) => {
      const given = new Promise<never>((_, no) => o.signal?.addEventListener('abort', () => no(new DOMException('given up', 'AbortError'))))
      given.catch(() => {})
      const before = last.get(name) ?? Promise.resolve()
      const got = before.then(() => (o.signal?.aborted ? undefined : run()))
      last.set(name, got.catch(() => {}))
      return Promise.race([got, given])
    },
  }
}

type Tab = typeof import('../chainStore')
let taking: Tab
let unpinning: Tab
let old: NostrEvent[]
let fresh: NostrEvent[]

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('navigator', { locks: locks() })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  gate.commit = gate.unpin = null
  gate.looks = 0
  old = chainOf(620, 1_000)
  fresh = chainOf(10, 900_000)
  vi.resetModules()
  taking = await import('../chainStore')
  vi.resetModules()
  unpinning = await import('../chainStore')
  taking.noteCommitted(pk, [], [])
  for (const c of [old, fresh]) { taking.saveRows(pk, want(c)); await taking.chainRowsSettled() }
  taking.setRowsPatience({ retry: 60_000 })
  log.length = 0
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

/** The chain on this test's own database, over a connection opened for it. */
const kept = async (): Promise<string[]> => {
  const { withEventDb } = await import('../eventDb/connection')
  const { readChain } = await import('../eventDb/chainRows')
  return ids((await withEventDb((db) => readChain(db, pk)))!.events)
}

describe('two tabs, one unpinning and one taking a long chain back', () => {
  it('the unpinning waits for the whole commit, and then finds another chain and lets it be', { timeout: 60_000 }, async () => {
    const d = door()
    gate.commit = d.shut
    taking.saveRows(pk, want(old))
    await vi.waitFor(() => expect(log).toEqual(['commit']))
    const pass = unpinning.unpinOldChains(pk)
    await vi.waitFor(() => expect(gate.looks).toBe(1))
    await new Promise((r) => setTimeout(r, 30))
    expect(log).toEqual(['commit'])
    d.open()
    expect(await pass).toBe(0)
    await taking.chainRowsSettled()
    expect(log).toEqual(['commit', 'committed', 'unpin', 'unpinned null'])
    expect(await kept()).toEqual(ids(old))
  })

  it('the commit waits for one part of the unpinning, and lands the first time', { timeout: 60_000 }, async () => {
    const d = door()
    gate.unpin = d.shut
    const pass = unpinning.unpinOldChains(pk)
    await vi.waitFor(() => expect(log).toEqual(['unpin']))
    taking.saveRows(pk, want(old))
    await new Promise((r) => setTimeout(r, 30))
    expect(log).toEqual(['unpin'])
    d.open()
    await pass
    await taking.chainRowsSettled()
    expect(log.slice(0, 4)).toEqual(['unpin', 'unpinned 200', 'commit', 'committed'])
    expect(log.filter((l) => l === 'commit')).toHaveLength(1)
    expect(await kept()).toEqual(ids(old))
  })

  it('a tab frozen with the turn in hand holds a chain\'s save up for TURN_WAIT_MS and no longer', { timeout: 60_000 }, async () => {
    void (navigator as unknown as { locks: ReturnType<typeof locks> }).locks.request(`onosendai:chain:long:${pk}`, {}, () => new Promise(() => {}))
    const real = globalThis.setTimeout
    const waits: number[] = []
    vi.stubGlobal('setTimeout', (f: () => void, ms?: number, ...x: unknown[]) => { if (ms === taking.TURN_WAIT_MS) { waits.push(ms); return real(f, 20) } return real(f, ms, ...x) })
    taking.saveRows(pk, want(old))
    await taking.chainRowsSettled()
    expect(waits.length).toBeGreaterThan(0)
    expect(await kept()).toEqual(ids(old))
  })
})
