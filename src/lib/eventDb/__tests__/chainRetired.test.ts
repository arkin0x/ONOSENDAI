/**
 * chainRetired.test.ts - a long chain taken back over a respawn that lost, and the rows of chains nobody is on any
 * more, on fake-indexeddb.
 *
 * What would go wrong silently: a take-back that is one transaction as long as the old chain (the hang of 2026-12-19,
 * the other way round); one cut short, or raced by another tab, that leaves a chain neither whole nor the one before;
 * and an unpinning that lets go of a row something still needs, or of one a long commit is about to make the chain.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { closeEventDb, withEventDb } from '../connection'
import { chainHead, commitChain, commitSizes, readChain, retiredRows, setAsideBranch, unpinRetired, type ChainCommit } from '../chainRows'
import { budget, getRows, ingest } from '../store'
import type { NostrEvent } from '../../events'

/** A long chain made short: fake-indexeddb takes a minute over thousands of rows, and the batches are what is tested. */
const BATCH = 100
commitSizes.from = 50
commitSizes.batch = BATCH

const sk = generateSecretKey()
const pk = getPublicKey(sk)

/** Rows are flagged checked and never verified here, so an action needs an id and its links, not a signature: thousands are made at once. */
let made = 0
const fakeId = (): string => (++made).toString(16).padStart(64, '0')
function chainOf(n: number, at: number, name = 'hop'): NostrEvent[] {
  const spawn: NostrEvent = { id: fakeId(), pubkey: pk, created_at: at, kind: 3333, tags: [['A', 'spawn'], ['C', pk]], content: '', sig: 'a'.repeat(128) }
  const out = [spawn]
  while (out.length < n) {
    const i = out.length
    out.push({ id: fakeId(), pubkey: pk, created_at: at + i, kind: 3333, tags: [['A', name], ['e', spawn.id, '', 'genesis'], ['e', out[i - 1].id, '', 'previous']], content: '', sig: 'a'.repeat(128) })
  }
  return out
}

function commit(events: NostrEvent[], keep: number, expectHead: string | null, acked = true): ChainCommit {
  return {
    pubkey: pk, keep, rows: events.slice(keep).map((event) => ({ event, nip01: 1 as const, acked })), acks: [],
    length: events.length, headId: events[events.length - 1].id, spawnId: events[0].id, savedAt: 5, held: false, stats: {}, expectHead,
  }
}
const commitIt = (c: ChainCommit) => withEventDb((db) => commitChain(db, c))
const ids = (events: readonly { id: string }[]): string[] => events.map((e) => e.id)
const read = async (): Promise<string[] | null> => { const r = await withEventDb((db) => readChain(db, pk)); return r && ids(r.events) }
const headOf = (c: NostrEvent[]): string => c[c.length - 1].id
const rows = (events: readonly { id: string }[]) => withEventDb((db) => getRows(db, ids(events)))
const pinned = async (events: readonly { id: string }[]): Promise<number> => (await rows(events)).filter((r) => r.pin === 1).length

/** Rows written, by transaction, while `run` runs. */
async function writesByTx(run: () => Promise<unknown>): Promise<number[]> {
  const proto = IDBObjectStore.prototype as unknown as { put: (...x: unknown[]) => unknown }
  const real = proto.put
  const n = new Map<unknown, number>()
  proto.put = function (this: IDBObjectStore, ...x: unknown[]) { if (this.name === 'events') n.set(this.transaction, (n.get(this.transaction) ?? 0) + 1); return real.apply(this, x) }
  try { await run() } finally { proto.put = real }
  return [...n.values()]
}

/** Everything a page does to these rows' earlier chains, as lib/chainStore.ts unpinOldChains asks it. */
async function unpinAll(): Promise<number> {
  const old = await withEventDb((db) => retiredRows(db, pk))
  if (!old) return -1
  return (await withEventDb((db) => unpinRetired(db, pk, old, old.ids, true))) ?? -2
}

beforeEach(() => {
  closeEventDb()
  ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
})

describe('a long chain taken back over a respawn that lost', () => {
  const N = 2 * BATCH + 30
  /** The old chain in rows, and a respawn of `short` actions over it. */
  async function respawned(short: number): Promise<{ old: NostrEvent[]; fresh: NostrEvent[] }> {
    const old = chainOf(N, 1_000)
    const fresh = chainOf(short, 900_000)
    expect((await commitIt(commit(old, 0, null))).status).toBe('ok')
    expect((await commitIt(commit(fresh, 0, headOf(old)))).status).toBe('ok')
    expect(await read()).toEqual(ids(fresh))
    return { old, fresh }
  }

  it('no transaction is as long as the chain, and it reads back whole', { timeout: 120_000 }, async () => {
    const { old, fresh } = await respawned(10)
    // Its rows as they are after the background pass: out of their places, so every one is written again.
    await unpinAll()
    const writes = await writesByTx(async () => expect(await commitIt(commit(old, 0, headOf(fresh)))).toMatchObject({ status: 'ok', changed: true }))
    expect(Math.max(...writes)).toBeLessThanOrEqual(BATCH)
    // The switch itself: the respawn's 10 out, the old chain's 10 in.
    expect(writes[writes.length - 1]).toBeLessThanOrEqual(20)
    expect(await read()).toEqual(ids(old))
    expect(await withEventDb((db) => chainHead(db, pk))).toMatchObject({ headId: headOf(old), length: N })
    expect(await pinned(old)).toBe(N)
    // The respawn's rows are out of the chain, and still here.
    expect((await rows(fresh)).filter((r) => r.chainOf !== undefined)).toHaveLength(0)
    expect(await rows(fresh)).toHaveLength(10)
  })

  it('rows that kept their places are not written again', { timeout: 120_000 }, async () => {
    // Longer than a cut clears whole (placesCleared), so the old rows are still at their places.
    const old = chainOf(520, 1_000)
    const fresh = chainOf(10, 900_000)
    await commitIt(commit(old, 0, null))
    await commitIt(commit(fresh, 0, headOf(old)))
    const writes = await writesByTx(async () => { await commitIt(commit(old, 0, headOf(fresh))) })
    // The 10 the respawn took and the first place dropped, and the respawn's own 10.
    expect(writes.reduce((x, y) => x + y, 0)).toBeLessThanOrEqual(21)
    expect(await read()).toEqual(ids(old))
  })

  it('cut short anywhere, the chain on show is whole, and the next try finishes', { timeout: 240_000 }, async () => {
    const { old, fresh } = await respawned(10)
    await unpinAll()
    const proto = IDBObjectStore.prototype as unknown as { put: (...x: unknown[]) => unknown }
    const real = proto.put
    // In the first batch, on its edge, in the next, in the last transaction's rows, and at the record itself.
    for (const at of [1, BATCH, BATCH + 1, 2 * BATCH + 1, -1]) {
      let n = 0
      proto.put = function (this: IDBObjectStore, ...x: unknown[]) {
        if (at === -1 ? this.name === 'chains' : this.name === 'events' && ++n > at) throw new DOMException('cut', 'QuotaExceededError')
        return real.apply(this, x)
      }
      try { await commitIt(commit(old, 0, headOf(fresh))).catch(() => {}) } finally { proto.put = real }
      closeEventDb()
      const shown = await read()
      // The small cuts later on may have had nothing left to write before the switch: then it is the other chain, whole.
      expect([ids(fresh).join(), ids(old).join()]).toContain(shown!.join())
      if (shown![0] === old[0].id) return
    }
    expect((await commitIt(commit(old, 0, headOf(fresh)))).status).toBe('ok')
    expect(await read()).toEqual(ids(old))
  })

  it('a move another tab lands between two batches wins: the take-back is lost, and that tab\'s chain is whole', { timeout: 120_000 }, async () => {
    const { old, fresh } = await respawned(10)
    await unpinAll()
    const grown = [...fresh, ...chainOf(11, 900_000).slice(10).map((e) => ({ ...e, tags: [['A', 'hop'], ['e', fresh[0].id, '', 'genesis'], ['e', headOf(fresh), '', 'previous']] }))]
    const proto = IDBDatabase.prototype as unknown as { transaction: (...x: unknown[]) => unknown }
    const real = proto.transaction
    let writes = 0
    let other: Promise<unknown> | null = null
    proto.transaction = function (this: IDBDatabase, ...x: unknown[]) {
      // Queued right after the first batch, so before the second.
      const tx = real.apply(this, x)
      if (x[1] === 'readwrite' && ++writes === 1) other = Promise.resolve().then(() => commitChain(this, commit(grown, 10, headOf(fresh))))
      return tx
    }
    let result
    try { result = await commitIt(commit(old, 0, headOf(fresh))); await other } finally { proto.transaction = real }
    expect(result).toMatchObject({ status: 'lost', record: { headId: headOf(grown), length: 11 } })
    expect(await read()).toEqual(ids(grown))
    // And that chain grows over the places the take-back had taken, reading as itself.
    const more = [...grown, ...Array.from({ length: 40 }, (_, i): NostrEvent => ({ ...fresh[1], id: fakeId(), created_at: 950_000 + i }))]
    expect((await commitIt(commit(more, 11, headOf(grown)))).status).toBe('ok')
    expect(await read()).toEqual(ids(more))
  })

  it('asked again after it landed, it changes nothing', { timeout: 120_000 }, async () => {
    const { old, fresh } = await respawned(10)
    const c = commit(old, 0, headOf(fresh))
    await commitIt(c)
    expect(await commitIt(c)).toMatchObject({ status: 'ok', changed: false, repeated: true })
    expect(await read()).toEqual(ids(old))
  })

  it('replacing a long chain by a shorter long one, and rows of the chain on show at other places, both switch whole', { timeout: 120_000 }, async () => {
    const { old, fresh } = await respawned(90)
    const shorter = chainOf(70, 1_900_000)
    expect((await commitIt(commit(shorter, 0, headOf(fresh)))).status).toBe('ok')
    expect(await read()).toEqual(ids(shorter))
    // A forked chain held in another order: its rows are the ones on show, moved.
    const turned = [shorter[0], ...old.slice(1, 180), ...shorter.slice(1)]
    expect((await commitIt(commit(turned, 1, headOf(shorter)))).status).toBe('ok')
    expect(await read()).toEqual(ids(turned))
  })
})

describe('rows of chains nobody is on any more', () => {
  it('are unpinned, counted as such, out of any place, and still here', async () => {
    const old = chainOf(60, 1_000)
    const now = chainOf(10, 900_000)
    await commitIt(commit(old, 0, null))
    await commitIt(commit(now, 0, headOf(old)))
    expect(await unpinAll()).toBe(60)
    expect(await pinned(old)).toBe(0)
    expect((await rows(old)).filter((r) => r.chainOf !== undefined || r.chainN !== undefined)).toEqual([])
    expect(await rows(old)).toHaveLength(60)
    expect(await pinned(now)).toBe(10)
    expect(await read()).toEqual(ids(now))
    expect(await withEventDb(budget)).toMatchObject({ pinnedRows: 10, unpinnedRows: 60 })
    // Once for each chain: not looked at again until there is another.
    expect(await withEventDb((db) => retiredRows(db, pk))).toBeNull()
    await commitIt(commit(chainOf(3, 950_000), 0, headOf(now)))
    expect(await withEventDb((db) => retiredRows(db, pk))).not.toBeNull()
  })

  it('never a move no relay has, a ride, a branch set aside, or anything of the current chain', async () => {
    const old = chainOf(20, 1_000)
    const rides = chainOf(5, 2_000, 'hyperjump')
    const aside = chainOf(4, 3_000)
    const now = chainOf(10, 900_000)
    // The newest five of the old chain were never published.
    const c = commit(old, 0, null)
    c.rows.slice(15).forEach((r) => { r.acked = false })
    await commitIt(c)
    await commitIt(commit(rides, 0, headOf(old)))
    await commitIt(commit(now, 0, headOf(rides)))
    await withEventDb((db) => setAsideBranch(db, pk, { events: aside, published: ids(aside), stats: {}, held: false, savedAt: 1 }))
    // A stretch of the current chain still being fetched, dated before its spawn by a device whose clock was off, in no place yet.
    const stretch: NostrEvent = { ...now[1], id: fakeId(), created_at: 500 }
    // Somebody else's move, kept for a reason of its own.
    const theirs = finalizeEvent({ kind: 3333, created_at: 600, tags: [], content: '' }, generateSecretKey()) as NostrEvent
    await withEventDb((db) => ingest(db, [{ event: stretch, nip01: 1, pin: true, relay: 'wss://r/' }, { event: theirs, nip01: 1, pin: true, relay: 'wss://r/' }]))
    // The old chain's 15 published, and the ride chain's spawn.
    expect(await unpinAll()).toBe(16)
    expect(await pinned(old.slice(15))).toBe(5)
    expect(await pinned(rides.slice(1))).toBe(4)
    expect(await pinned(aside)).toBe(4)
    expect(await pinned(now)).toBe(10)
    expect(await pinned([stretch, theirs])).toBe(2)
  })

  it('a chain changed since the look unpins nothing', async () => {
    const old = chainOf(20, 1_000)
    const now = chainOf(10, 900_000)
    await commitIt(commit(old, 0, null))
    await commitIt(commit(now, 0, headOf(old)))
    const look = (await withEventDb((db) => retiredRows(db, pk)))!
    await commitIt(commit(old, 0, headOf(now)))
    expect(await withEventDb((db) => unpinRetired(db, pk, look, look.ids, true))).toBeNull()
    expect(await pinned(old)).toBe(20)
  })

  it('waiting behind a busy database, neither the look for them nor the unpinning holds up a move\'s look at the chain', async () => {
    const old = chainOf(20, 1_000)
    const now = chainOf(10, 900_000)
    await commitIt(commit(old, 0, null))
    await commitIt(commit(now, 0, headOf(old)))
    const found = (await withEventDb((db) => retiredRows(db, pk)))!
    for (const pass of [(db: IDBDatabase) => retiredRows(db, pk), (db: IDBDatabase) => unpinRetired(db, pk, found, found.ids, true)]) {
      const order: string[] = []
      await withEventDb(async (db) => {
        // The rows are being written, by a long commit or another tab.
        const tx = db.transaction(['events'], 'readwrite')
        let holding = true
        const spin = (): void => { tx.objectStore('events').get('nobody').onsuccess = () => { if (holding) spin() } }
        spin()
        const free = new Promise<void>((done) => { tx.oncomplete = () => { order.push('free'); done() } })
        const passed = pass(db).then(() => { order.push('passed') })
        await new Promise((r) => setTimeout(r, 50))
        // A verdict noted on the record meanwhile (chainVerdicts.ts), then the look before a move.
        db.transaction(['chains'], 'readwrite').objectStore('chains').get('nobody')
        const seen = chainHead(db, pk).then((r) => { order.push('look'); return r })
        await Promise.race([seen, new Promise((r) => setTimeout(r, 1_000))])
        holding = false
        expect((await seen)?.headId).toBe(headOf(now))
        await Promise.all([free, passed])
      })
      expect(order).toEqual(['look', 'free', 'passed'])
    }
    expect(await pinned(old)).toBe(0)
  })

  it('beside another tab\'s take-back, no row of the chain is ever left unpinned', { timeout: 120_000 }, async () => {
    const old = chainOf(BATCH + 40, 1_000)
    const now = chainOf(10, 900_000)
    await commitIt(commit(old, 0, null))
    await commitIt(commit(now, 0, headOf(old)))
    const look = (await withEventDb((db) => retiredRows(db, pk)))!
    const proto = IDBDatabase.prototype as unknown as { transaction: (...x: unknown[]) => unknown }
    const real = proto.transaction
    let writes = 0
    let pass: Promise<unknown> | null = null
    proto.transaction = function (this: IDBDatabase, ...x: unknown[]) {
      const tx = real.apply(this, x)
      if (x[1] === 'readwrite' && ++writes === 1) pass = Promise.resolve().then(() => unpinRetired(this, pk, look, look.ids, true))
      return tx
    }
    let shown: string[] | null = null
    const c = commit(old, 0, headOf(now))
    try {
      // The pass empties places the first batch had filled, so the switch refuses (withEventDb would ask again by itself).
      await withEventDb(async (db) => { try { return await commitChain(db, c) } catch { return null } }).then((r) => expect(r).toBeNull())
      expect(await pass).toBeGreaterThan(0)
      shown = await read()
    } finally { proto.transaction = real }
    expect(shown).toEqual(ids(now))
    expect((await commitIt(c)).status).toBe('ok')
    expect(await read()).toEqual(ids(old))
    expect(await pinned(old)).toBe(old.length)
  })
})
