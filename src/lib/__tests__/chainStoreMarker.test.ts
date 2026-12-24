/**
 * chainStoreMarker.test.ts - what waits for a commit to land (lib/chainStore.ts
 * ChainWant onCommitted), and the patience a big commit gets before the worker
 * is given up (commitPatienceMs). 2026-11-30: a 20,000-move catch-up was one
 * commit; given up after 10 s, the worker was terminated mid-write, and a
 * reload then found the rows marker over rows that never landed (SAVED CHAIN
 * CLEARED). Fake-indexeddb, no worker: the database runs here.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The spare key's quota, in characters: past it localStorage refuses a value, as a full one does. */
const quota = vi.hoisted(() => ({ max: Infinity }))
vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { if (String(v).length > quota.max) throw new DOMException('full', 'QuotaExceededError'); m.set(k, String(v)) },
  }
})

/** The first commit of a whole chain, still running (stuckRepro, the storage investigation). */
const hang = vi.hoisted(() => ({ on: false }))
vi.mock('../eventDb/chainRows', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../eventDb/chainRows')>()
  return { ...actual, commitChain: (db: IDBDatabase, c: { rows: unknown[] }, now?: number) => (hang.on && c.rows.length > 10 ? new Promise(() => {}) : actual.commitChain(db, c as never, now)) }
})
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../events'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const action = (n: number): NostrEvent => finalizeEvent({ kind: 3333, created_at: 1000 + n, tags: [['A', 'hop']], content: '' }, sk) as NostrEvent

beforeEach(() => {
  // One identity for the whole file: what a test left in the spare key is not the next one's.
  localStorage.clear()
  ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
  vi.resetModules()
})

describe('a save that waits for its commit', () => {
  it('runs onCommitted once its commit has landed, and the rows then hold the chain', async () => {
    const cs = await import('../chainStore')
    cs.noteCommitted(pk, [], [])
    const chain = [action(1), action(2)]
    const landed: number[] = []
    cs.saveRows(pk, { events: chain, isPublished: () => true, nip01Of: () => 1, held: false, stats: {}, savedAt: 1, onCommitted: () => landed.push(Date.now()) })
    expect(landed).toHaveLength(0)
    await cs.chainRowsSettled()
    expect(landed).toHaveLength(1)
    expect(cs.committedHead(pk)).toEqual({ headId: chain[1].id, length: 2 })
  })

  it('never runs it for a commit that did not land', async () => {
    const cs = await import('../chainStore')
    const client = await import('../eventDb/client')
    cs.noteCommitted(pk, [], [])
    cs.setRowsPatience({ retry: 60_000 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const spy = vi.spyOn(client, 'callEventDb').mockRejectedValue(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))
    let ran = false
    cs.saveRows(pk, { events: [action(1)], isPublished: () => true, nip01Of: () => 1, held: false, stats: {}, savedAt: 1, onCommitted: () => { ran = true } })
    await cs.chainRowsSettled()
    expect(spy).toHaveBeenCalled()
    expect(ran).toBe(false)
  })
})

describe('a commit that ran out of time and landed after all (gate review of #1369, 7)', () => {
  it('is found by the next commit as this tab\'s own: no take-back, no fork, and the chain goes on from it', async () => {
    const cs = await import('../chainStore')
    const client = await import('../eventDb/client')
    cs.noteCommitted(pk, [], [])
    cs.setRowsPatience({ retry: 60_000, stuck: 60_000 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const a = Array.from({ length: 4 }, (_, i) => action(i))
    const save = (events: NostrEvent[]): void => cs.saveRows(pk, { events, isPublished: () => true, nip01Of: () => 1, held: false, stats: {}, savedAt: 1 })
    save(a.slice(0, 2))
    await cs.chainRowsSettled()
    // The next commit lands, but its caller hears only that it ran out of time (lib/eventDb/client.ts runHere).
    const real = client.callEventDb
    let timedOut = 0
    vi.spyOn(client, 'callEventDb').mockImplementation((async (op: string, args: unknown[], patience?: number) => {
      const answered = await (real as (o: string, a: unknown[], p?: number) => Promise<unknown>)(op, args, patience)
      if (op === 'commitChain' && timedOut === 0) { timedOut++; throw Object.assign(new Error('late'), { name: 'TimeoutError' }) }
      return answered
    }) as never)
    save(a.slice(0, 3))
    await cs.chainRowsSettled()
    expect(timedOut).toBe(1)
    expect(cs.committedHead(pk)).toEqual({ headId: a[1].id, length: 2 })
    // The store is let go meanwhile: a move asked about goes out without it.
    expect(cs.chainStuck(pk)).toBe(true)
    // The next save is made from before the late one: its commit finds that head, this tab's own.
    save(a.slice(0, 4))
    await cs.chainRowsSettled()
    expect(cs.takingBack(pk)).toBe(false)
    expect(cs.chainLost(pk, a[3].id)).toBe(false)
    expect(cs.chainHeld(pk)).toBe(false)
    expect(cs.chainStuck(pk)).toBe(false)
    expect(cs.committedHead(pk)).toEqual({ headId: a[3].id, length: 4 })
    const read = await cs.readRows(pk)
    expect(read && read !== 'unreadable' && read !== 'timeout' ? read.events.map((e) => e.id) : null).toEqual(a.map((e) => e.id))
  })
})

describe('a commit that ran out of time and did not land, or landed after an error (review of #1369, N2, N3)', () => {
  type Call = (o: string, a: unknown[], p?: number) => Promise<unknown>
  async function setUp() {
    const cs = await import('../chainStore')
    const client = await import('../eventDb/client')
    cs.noteCommitted(pk, [], [])
    cs.setRowsPatience({ retry: 60_000, stuck: 60_000 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const a = Array.from({ length: 5 }, (_, i) => action(i))
    const save = (events: NostrEvent[]): void => cs.saveRows(pk, { events, isPublished: () => true, nip01Of: () => 1, held: false, stats: {}, savedAt: 1 })
    save(a.slice(0, 2))
    await cs.chainRowsSettled()
    return { cs, client, a, save, real: client.callEventDb as unknown as Call }
  }
  /** Another tab's commit, straight to the rows: `events` from the head both tabs had (`keep`). */
  async function otherTabCommits(events: NostrEvent[], keep: number): Promise<void> {
    const { withEventDb } = await import('../eventDb/connection')
    const { commitChain } = await import('../eventDb/chainRows')
    const r = await withEventDb((db) => commitChain(db, { pubkey: pk, expectHead: events[keep - 1].id, keep, rows: events.slice(keep).map((event) => ({ event, nip01: 1, acked: false })), acks: [], length: events.length, headId: events[events.length - 1].id, spawnId: events[0].id, savedAt: 1, held: false, stats: {} }))
    expect(r.status).toBe('ok')
  }

  it('one that never landed, then another tab wins: taken back, nothing of the other tab adopted as this tab\'s own', async () => {
    const { cs, client, a, save, real } = await setUp()
    let first = true
    vi.spyOn(client, 'callEventDb').mockImplementation((async (op: string, args: unknown[], p?: number) => {
      if (op === 'commitChain' && first) { first = false; throw Object.assign(new Error('late'), { name: 'TimeoutError' }) }
      return real(op, args, p)
    }) as never)
    save(a.slice(0, 3))
    await cs.chainRowsSettled()
    const other = action(99)
    await otherTabCommits([...a.slice(0, 2), other], 2)
    save(a.slice(0, 4))
    await cs.chainRowsSettled()
    expect(cs.takingBack(pk)).toBe(true)
    expect(cs.chainLost(pk, a[3].id)).toBe(true)
    expect(cs.committedHead(pk)).toEqual({ headId: a[1].id, length: 2 })
  })

  it('one that times out, a plain error, then the first lands: the next commit still finds it as this tab\'s own', async () => {
    const { cs, client, a, save, real } = await setUp()
    let calls = 0
    let landA: (() => Promise<unknown>) | null = null
    vi.spyOn(client, 'callEventDb').mockImplementation((async (op: string, args: unknown[], p?: number) => {
      if (op !== 'commitChain') return real(op, args, p)
      calls++
      // A: out of time before it opened its transaction; it lands later, when the test says.
      if (calls === 1) { landA = () => real(op, args, p); throw Object.assign(new Error('late'), { name: 'TimeoutError' }) }
      // B: a plain failure.
      if (calls === 2) throw Object.assign(new Error('broken'), { name: 'UnknownError' })
      return real(op, args, p)
    }) as never)
    save(a.slice(0, 3))
    await cs.chainRowsSettled()
    save(a.slice(0, 4))
    await cs.chainRowsSettled()
    expect(calls).toBe(2)
    await landA!()
    // C: made from before A, it meets A's head.
    save(a.slice(0, 5))
    await cs.chainRowsSettled()
    expect(cs.takingBack(pk)).toBe(false)
    expect(cs.chainLost(pk, a[4].id)).toBe(false)
    expect(cs.committedHead(pk)).toEqual({ headId: a[4].id, length: 5 })
  })
})

describe('a WALK step\'s commit adds its row to what is committed (owner\'s diag, 2026-12-03)', () => {
  it('appends, a commit that replaces, and the moves let go early are all as when the whole list was built again', async () => {
    const cs = await import('../chainStore')
    const start: string[] = []
    cs.noteCommitted(pk, start, [])
    const a = Array.from({ length: 6 }, (_, i) => action(i))
    const save = (events: NostrEvent[]): void => cs.saveRows(pk, { events, isPublished: () => true, nip01Of: () => 1, held: false, stats: {}, savedAt: 1 })
    save(a.slice(0, 3))
    await cs.chainRowsSettled()
    expect(cs.committedHead(pk)).toEqual({ headId: a[2].id, length: 3 })
    // Let go before its commit (nothing running): out, until a commit lands it.
    expect(await cs.chainLanded(pk, a[3].id)).toBe(true)
    expect(cs.wentOut(pk, a[3].id)).toBe(true)
    save(a.slice(0, 4))
    await cs.chainRowsSettled()
    expect(cs.committedHead(pk)).toEqual({ headId: a[3].id, length: 4 })
    expect(cs.wentOut(pk, a[3].id)).toBe(false)
    save(a.slice(0, 5))
    await cs.chainRowsSettled()
    expect(cs.committedHead(pk)).toEqual({ headId: a[4].id, length: 5 })
    for (const e of a.slice(0, 5)) expect(await cs.chainLanded(pk, e.id)).toBe(true)
    // The array handed to noteCommitted is never written to.
    expect(start).toEqual([])
    // A commit that replaces the head: what is committed is the chain saved, not the old one plus the new row.
    const b5 = action(50)
    save([...a.slice(0, 4), b5])
    await cs.chainRowsSettled()
    expect(cs.committedHead(pk)).toEqual({ headId: b5.id, length: 5 })
    save([...a.slice(0, 4), b5, a[5]])
    await cs.chainRowsSettled()
    expect(cs.committedHead(pk)).toEqual({ headId: a[5].id, length: 6 })
    const read = await cs.readRows(pk)
    expect(read && read !== 'unreadable' && read !== 'timeout' ? read.events.map((e) => e.id) : null).toEqual([...a.slice(0, 4), b5, a[5]].map((e) => e.id))
  })
})

describe('acks a commit carries: only from what is committed and not acked (owner\'s frame drops, 2026-12-03)', () => {
  it('each commit acks exactly what the whole-chain pass would, in chain order, and the rows read back acked', async () => {
    const cs = await import('../chainStore')
    const client = await import('../eventDb/client')
    const calls = vi.spyOn(client, 'callEventDb')
    cs.noteCommitted(pk, [], [])
    const a = Array.from({ length: 8 }, (_, i) => action(i))
    const ok = new Set<string>()
    const want = (events: NostrEvent[]): Parameters<typeof cs.saveRows>[1] => ({ events, isPublished: (id: string) => ok.has(id), nip01Of: () => 1, held: false, stats: {}, savedAt: 1 })
    /** What the old pass over every committed id would ack now, given the acks so far. */
    const acked = new Set<string>()
    const commitsSeen = (): Array<{ acks: string[]; rows: Array<{ event: { id: string }; acked: boolean }> }> => calls.mock.calls.filter((c) => c[0] === 'commitChain').map((c) => (c[1] as unknown as [string, { acks: string[]; rows: Array<{ event: { id: string }; acked: boolean }> }])[1])
    const step = async (events: NostrEvent[], nowOk: string[]): Promise<void> => {
      for (const id of nowOk) ok.add(id)
      const committed = commitsSeen().flatMap((c) => c.rows.map((r) => r.event.id))
      const expected = committed.filter((id) => events.some((e) => e.id === id) && ok.has(id) && !acked.has(id))
      cs.saveRows(pk, want(events))
      await cs.chainRowsSettled()
      const last = commitsSeen().at(-1)!
      expect(last.acks).toEqual(expected)
      for (const id of last.acks) acked.add(id)
      for (const r of last.rows) if (r.acked) acked.add(r.event.id)
    }
    await step(a.slice(0, 3), [a[0].id])
    await step(a.slice(0, 4), [a[2].id, a[1].id])
    await step(a.slice(0, 5), [])
    await step(a.slice(0, 6), [a[4].id, a[3].id])
    // A replacing commit (the head swapped): the list is built again, and acks still come right after it.
    const b6 = action(60)
    await step([...a.slice(0, 5), b6], [])
    await step([...a.slice(0, 5), b6, a[7]], [b6.id, a[5].id, a[7].id])
    await step([...a.slice(0, 5), b6, a[7]], [])
    expect(commitsSeen().at(-1)!.acks).toEqual([])
    const read = await cs.readRows(pk)
    expect(read && read !== 'unreadable' && read !== 'timeout' ? read.published.sort() : null).toEqual([...a.slice(0, 5), b6, a[7]].map((e) => e.id).filter((id) => ok.has(id)).sort())
  })
})

describe('a move while the first whole-chain commit runs', () => {
  it('its look reads the record anyway, and it is not held as a store that stopped answering', async () => {
    const cs = await import('../chainStore')
    hang.on = true
    try {
      const evs = Array.from({ length: 41 }, (_, i) => action(i))
      cs.setRowsPatience({ read: 300, stuck: 300, land: 100 })
      const said: boolean[] = []
      cs.onChainStuck((_p, stuck) => { said.push(stuck) })
      cs.noteCommitted(pk, [], [])
      const want = (n: number) => ({ events: evs.slice(0, n), isPublished: (id: string) => id !== evs[40].id, nip01Of: () => 1 as const, held: false, stats: {}, savedAt: 1 })
      cs.saveRows(pk, want(40))
      // Nothing landed yet, and no other tab: the look says so, rather than running out of time.
      expect(await cs.rowsHead(pk)).toBeNull()
      cs.saveRows(pk, want(41))
      // Patient, as any move before rows: it goes out after the land patience, and nothing says the store stopped.
      expect(await cs.chainLanded(pk, evs[40].id)).toBe(true)
      await new Promise((r) => setTimeout(r, 600))
      expect(said).toEqual([])
      // A small save not committed goes to the spare key whole, the unsent move with it.
      cs.flushRowsToTail()
      expect(cs.readTail(pk).map((e) => e.id)).toEqual(evs.map((e) => e.id))
    } finally { hang.on = false }
  })
})

describe('the spare key', () => {
  it('the whole save first; refused, only what no relay has: a whole chain from the relays is too big for it', async () => {
    const cs = await import('../chainStore')
    hang.on = true
    quota.max = 10_000
    try {
      const evs = Array.from({ length: 301 }, (_, i) => action(i))
      cs.noteCommitted(pk, [], [])
      cs.saveRows(pk, { events: evs, isPublished: (id: string) => id !== evs[300].id, nip01Of: () => 1 as const, held: false, stats: {}, savedAt: 1 })
      cs.flushRowsToTail()
      expect(cs.readTail(pk).map((e) => e.id)).toEqual([evs[300].id])
      // With room, the whole save goes, the published actions too.
      quota.max = Infinity
      cs.flushRowsToTail()
      expect(cs.readTail(pk)).toHaveLength(301)
    } finally { hang.on = false; quota.max = Infinity }
  })
})

describe('?compact=1, the owner\'s preview test', () => {
  it('is honored on a preview or local host, and never even stored on the production host', async () => {
    localStorage.removeItem('onosendai:chain-compact-force')
    vi.stubGlobal('location', { hostname: 'onosendai.tech', search: '?compact=1' })
    try {
      const prod = await import('../chainStore')
      expect(localStorage.getItem('onosendai:chain-compact-force')).toBeNull()
      localStorage.setItem('onosendai:chain-compact-force', '1')
      expect(prod.compactionForced()).toBe(false)
      localStorage.removeItem('onosendai:chain-compact-force')
      vi.resetModules()
      vi.stubGlobal('location', { hostname: 'localhost', search: '?compact=1' })
      const local = await import('../chainStore')
      expect(localStorage.getItem('onosendai:chain-compact-force')).toBe('1')
      expect(local.compactionForced()).toBe(true)
    } finally { vi.unstubAllGlobals(); localStorage.removeItem('onosendai:chain-compact-force') }
  })
})

describe('commitPatienceMs', () => {
  it('gives a move the usual patience, and a whole chain time to be written', async () => {
    const { commitPatienceMs } = await import('../chainStore')
    const { WORKER_PATIENCE_MS } = await import('../eventDb/client')
    expect(commitPatienceMs(1)).toBeLessThan(WORKER_PATIENCE_MS + 100)
    expect(commitPatienceMs(20_000)).toBeGreaterThanOrEqual(120_000)
  })
})
