/**
 * chainSlim.test.ts - a chain's rows moved to the compact form
 * (chainRows.ts slimChainRows): only rows checked and on a relay, verified
 * before anything is written and read back after, still read as the chain and
 * still checked, a damaged one still cut, and nothing deleted.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { closeEventDb, withEventDb } from '../connection'
import { BATCH_FROM_ROWS, COMMIT_BATCH, checkChainRows, commitChain, flagRows, markSeen, migrateChain, readChain, rehydrateRows, slimChainRows, type ChainCommit } from '../chainRows'
import { markChainVerdicts, verdictOf } from '../chainVerdicts'
import { getRows } from '../store'
import { CHAIN_RULES_EPOCH } from '../../chainRulesEpoch'
import { buildChain, hopTemplate, positionHex, spawnTemplate, type NostrEvent } from '../../events'
import { isSlim } from '../../slimEvent'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const at = (k: number): { x: bigint; y: bigint; z: bigint } => ({ x: home.x + BigInt(k), y: home.y, z: home.z })
const hex = (n: number, seed: number): string => { let s = ''; let x = seed; while (s.length < n) { x = (x * 1103515245 + 12345) >>> 0; s += x.toString(16).padStart(8, '0') } return s.slice(0, n) }

function chainOf(n: number): NostrEvent[] {
  const out: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent]
  for (let k = 1; k < n; k++) {
    out.push(finalizeEvent(hopTemplate({
      createdAt: 1_000 + k, genesisId: out[0].id, previousId: out[k - 1].id,
      prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane), to: at(k), plane: home.plane, proofHash: hex(64, k), mn: hex(16, k), mp: hex(8_192, k),
    }), sk) as NostrEvent)
  }
  return out
}

const CANON = 'wss://relay.onosendai.tech/'
const ruleView = (v: unknown): string => JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? `${x}n` : k === 'mp' ? undefined : x))

/** A chain in rows, every row flagged checked, the ones in `acked` taken by a relay. */
async function seeded(chain: NostrEvent[], acked: (i: number) => boolean = () => true): Promise<void> {
  await withEventDb((db) => migrateChain(db, { pubkey: pk, source: { events: chain, published: chain.filter((_, i) => acked(i)).map((e) => e.id), stats: {}, held: false, savedAt: 1 }, parted: [], from: ['test'] }))
  await withEventDb((db) => flagRows(db, chain))
  // The canonical relay holds every one (lib/canonicalHeld.ts): the evidence compaction needs.
  await withEventDb((db) => markSeen(db, pk, chain.map((e) => e.id), CANON))
}

beforeEach(() => {
  closeEventDb()
  ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
})

describe('slimChainRows', () => {
  it('moves a chain to the compact form: the same chain, about a tenth of the bytes, checked as before', async () => {
    const chain = chainOf(30)
    await seeded(chain)
    const before = await withEventDb((db) => getRows(db, chain.map((e) => e.id)))
    const run = await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    // The spawn has no openings to drop.
    expect(run).toEqual({ slimmed: 29, kept: 1, unread: null })
    const read = await withEventDb((db) => readChain(db, pk))
    expect(read!.events.map((e) => e.id)).toEqual(chain.map((e) => e.id))
    expect(read!.events.slice(1).every((e) => isSlim(e))).toBe(true)
    expect(ruleView(buildChain(read!.events, pk))).toBe(ruleView(buildChain(chain, pk)))
    const after = await withEventDb((db) => getRows(db, chain.map((e) => e.id)))
    const sum = (rows: Array<{ bytes: number }>) => rows.reduce((t, r) => t + r.bytes, 0)
    expect(sum(after)).toBeLessThan(sum(before) / 6)
    // Flags, place and relay mark kept.
    for (const r of after) { expect(r.nip01).toBe(1); expect(r.acked).toBe(1); expect(r.chainOf).toBe(pk) }
    // The load's check: no row bad, a slim row trusted as a flagged one is.
    expect((await withEventDb((db) => checkChainRows(db, pk, { verify: true, canonical: CANON }))).bad).toEqual([])
    // A second diet finds nothing to do.
    expect((await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))).slimmed).toBe(0)
  })

  it('leaves whole a row no relay has, a row not checked, a row the canonical relay is not known to hold, and a row of another chain', async () => {
    const chain = chainOf(9)
    await withEventDb((db) => migrateChain(db, { pubkey: pk, source: { events: chain, published: chain.filter((_, i) => i !== 3).map((e) => e.id), stats: {}, held: false, savedAt: 1 }, parted: [], from: ['test'] }))
    await withEventDb((db) => flagRows(db, chain.filter((_, i) => i !== 5)))
    // Another relay took action 7, and the canonical relay is not known to hold it.
    await withEventDb((db) => markSeen(db, pk, chain.filter((_, i) => i !== 7).map((e) => e.id), CANON))
    const run = await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    expect(run.slimmed).toBe(5)
    const rows = await withEventDb((db) => getRows(db, chain.map((e) => e.id)))
    expect(isSlim(rows[3])).toBe(false)
    expect(isSlim(rows[5])).toBe(false)
    expect(isSlim(rows[7])).toBe(false)
    const other = getPublicKey(generateSecretKey())
    expect((await withEventDb((db) => slimChainRows(db, other, chain.map((e) => e.id), CANON))).slimmed).toBe(0)
  })

  it('a row damaged after it was slimmed is cut by the load\'s check, as a damaged whole row is', async () => {
    const chain = chainOf(6)
    await seeded(chain)
    await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    await withEventDb((db) => new Promise<void>((resolve) => {
      const tx = db.transaction('events', 'readwrite')
      const os = tx.objectStore('events')
      const g = os.get(chain[3].id)
      g.onsuccess = () => { os.put({ ...g.result, created_at: g.result.created_at + 1 }) }
      tx.oncomplete = () => resolve()
    }))
    expect((await withEventDb((db) => checkChainRows(db, pk, { verify: true, canonical: CANON }))).bad).toEqual([chain[3].id])
  })

  it('a compact row missing the canonical relay\'s mark, or the relay mark, is never cut: it is asked for whole (review of #1033, N1)', async () => {
    const chain = chainOf(5)
    await seeded(chain)
    await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    await withEventDb((db) => new Promise<void>((resolve) => {
      const tx = db.transaction('events', 'readwrite')
      const os = tx.objectStore('events')
      const a = os.get(chain[2].id)
      a.onsuccess = () => { os.put({ ...a.result, seen: [] }) }
      const b = os.get(chain[3].id)
      b.onsuccess = () => { const { acked: _a, ...rest } = b.result; void _a; os.put(rest) }
      tx.oncomplete = () => resolve()
    }))
    const found = await withEventDb((db) => checkChainRows(db, pk, { verify: true, canonical: CANON }))
    expect(found.bad).toEqual([])
    expect(found.needsWhole.sort()).toEqual([chain[2].id, chain[3].id].sort())
  })

  it('a compact row never flagged checked is not cut either: it cannot be checked from its bytes, so it is asked for whole', async () => {
    const chain = chainOf(4)
    await seeded(chain)
    await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    await withEventDb((db) => new Promise<void>((resolve) => {
      const tx = db.transaction('events', 'readwrite')
      const os = tx.objectStore('events')
      const g = os.get(chain[2].id)
      g.onsuccess = () => { os.put({ ...g.result, nip01: 0 }) }
      tx.oncomplete = () => resolve()
    }))
    const found = await withEventDb((db) => checkChainRows(db, pk, { verify: true, canonical: CANON }))
    expect(found.bad).toEqual([])
    expect(found.needsWhole).toEqual([chain[2].id])
  })

  it('keeps the rows\' structural verdicts: the rules reach the same ones on the compact form', async () => {
    const chain = chainOf(10)
    await seeded(chain)
    await withEventDb((db) => markChainVerdicts(db, pk, CHAIN_RULES_EPOCH))
    await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    const rows = await withEventDb((db) => getRows(db, chain.map((e) => e.id)))
    for (const r of rows) expect(verdictOf(r, CHAIN_RULES_EPOCH)).toBe(1)
    expect((await withEventDb((db) => readChain(db, pk)))!.ruled).toHaveLength(10)
  })

  it('a move committed on top of compact rows is one whole row, and the chain reads on', async () => {
    const chain = chainOf(6)
    await seeded(chain)
    await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    const next = finalizeEvent(hopTemplate({
      createdAt: 2_000, genesisId: chain[0].id, previousId: chain[5].id,
      prevCoordHex: positionHex(at(5), home.plane), to: at(6), plane: home.plane, proofHash: hex(64, 99), mn: hex(16, 99), mp: hex(8_192, 99),
    }), sk) as NostrEvent
    const r = await withEventDb((db) => commitChain(db, { pubkey: pk, expectHead: chain[5].id, keep: 6, rows: [{ event: next, nip01: 1, acked: false }], acks: [], length: 7, headId: next.id, spawnId: chain[0].id, savedAt: 2, held: false, stats: {} }))
    expect(r.status).toBe('ok')
    const read = await withEventDb((db) => readChain(db, pk))
    expect(JSON.parse(JSON.stringify(read!.events[6]))).toEqual(JSON.parse(JSON.stringify(next)))
    expect(buildChain(read!.events, pk).map((a) => a.id)).toEqual([...chain, next].map((e) => e.id))
    expect((await withEventDb((db) => checkChainRows(db, pk, { verify: true, canonical: CANON }))).bad).toEqual([])
  })
})

describe('a long commit, in batches', () => {
  /** A chain of plain actions, cheap to sign in the hundreds. */
  const plain = (n: number, from = 0): NostrEvent[] => Array.from({ length: n }, (_, i) => finalizeEvent({ kind: 3333, created_at: 10_000 + from + i, tags: [['A', 'hop']], content: String(from + i) }, sk) as NostrEvent)
  const commitOf = (events: NostrEvent[], keep: number, expectHead: string | null): ChainCommit => ({ pubkey: pk, expectHead, keep, rows: events.slice(keep).map((event) => ({ event, nip01: 1, acked: true })), acks: [], length: events.length, headId: events[events.length - 1].id, spawnId: events[0].id, savedAt: 1, held: false, stats: {} })

  it('a fresh device takes in a whole chain: it reads as one, every row at its place', async () => {
    const chain = plain(COMMIT_BATCH + 450)
    const r = await withEventDb((db) => commitChain(db, commitOf(chain, 0, null)))
    expect(r).toMatchObject({ status: 'ok', changed: true })
    expect((await withEventDb((db) => readChain(db, pk)))!.events.map((e) => e.id)).toEqual(chain.map((e) => e.id))
  }, 60_000)

  it('rows written before the record names them are not the chain, and a later commit replaces them', async () => {
    const chain = plain(10)
    await withEventDb((db) => commitChain(db, commitOf(chain, 0, null)))
    // A batched commit cut short: rows past the record's length, no record change.
    const stray = plain(5, 100)
    await withEventDb((db) => new Promise<void>((resolve) => {
      const tx = db.transaction('events', 'readwrite')
      stray.forEach((e, i) => tx.objectStore('events').put({ ...e, tagx: [], seen: [], nip01: 1, proof: 0, chain: 0, bytes: 1, usedAt: 0, pin: 1, savedAt: 0, chainOf: pk, chainN: 10 + i }))
      tx.oncomplete = () => resolve()
    }))
    expect((await withEventDb((db) => readChain(db, pk)))!.events).toHaveLength(10)
    expect((await withEventDb((db) => checkChainRows(db, pk, { verify: true, canonical: CANON }))).bad).toEqual([])
    // A move on top: its place replaces the stray one, and the chain reads on.
    const next = [...chain, ...plain(1, 200)]
    expect((await withEventDb((db) => commitChain(db, commitOf(next, 10, chain[9].id)))).status).toBe('ok')
    expect((await withEventDb((db) => readChain(db, pk)))!.events.map((e) => e.id)).toEqual(next.map((e) => e.id))
  })

  it('another tab that moves while the batches go in makes the long commit lost, and its rows are never the chain', async () => {
    const chain = plain(5)
    await withEventDb((db) => commitChain(db, commitOf(chain, 0, null)))
    const long = [...chain, ...plain(Math.max(BATCH_FROM_ROWS, COMMIT_BATCH) + 100, 1_000)]
    const other = [...chain, ...plain(1, 5_000)]
    // The other tab's move lands between two of the long commit's batches.
    const proto = IDBDatabase.prototype as unknown as { transaction: (...x: unknown[]) => IDBTransaction }
    const real = proto.transaction
    let batches = 0
    let moved: Promise<unknown> | null = null
    proto.transaction = function (this: IDBDatabase, ...x: unknown[]) {
      if (x[1] === 'readwrite' && Array.isArray(x[0]) && (x[0] as string[]).includes('chains') && !(x[2] as { durability?: string } | undefined)?.durability && ++batches === 2 && !moved) {
        proto.transaction = real
        moved = commitChain(this, commitOf(other, 5, chain[4].id))
      }
      return real.apply(this, x)
    }
    try {
      const r = await withEventDb((db) => commitChain(db, commitOf(long, 5, chain[4].id)))
      await moved
      expect(r.status).toBe('lost')
    } finally { proto.transaction = real }
    expect((await withEventDb((db) => readChain(db, pk)))!.events.map((e) => e.id)).toEqual(other.map((e) => e.id))
    expect((await withEventDb((db) => checkChainRows(db, pk, { verify: true, canonical: CANON }))).bad).toEqual([])
  }, 60_000)
})

describe('marks that land with the row (review of #1033, N1)', () => {
  it('a commit marks the rows the canonical relay holds as it writes them; a note before the row existed is reported missing, to be kept', async () => {
    const chain = chainOf(4)
    const early = await withEventDb((db) => markSeen(db, pk, [chain[1].id], CANON))
    expect(early.missing).toEqual([chain[1].id])
    const rows = chain.map((event, i) => ({ event, nip01: 1 as const, acked: true, ...(i > 0 ? { seen: CANON } : {}) }))
    await withEventDb((db) => commitChain(db, { pubkey: pk, expectHead: null, keep: 0, rows, acks: [], length: 4, headId: chain[3].id, spawnId: chain[0].id, savedAt: 1, held: false, stats: {} }))
    const got = await withEventDb((db) => getRows(db, chain.map((e) => e.id)))
    expect(got.map((r) => r.seen.includes(CANON))).toEqual([false, true, true, true])
    expect((await withEventDb((db) => readChain(db, pk, CANON)))!.canonical).toEqual(chain.slice(1).map((e) => e.id))
  })

  it('rehydrateRows puts a whole copy over a compact row only, keeping its place and marks', async () => {
    const chain = chainOf(6)
    await seeded(chain)
    await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    const forged = { ...chain[3], content: 'x' }
    const done = await withEventDb((db) => rehydrateRows(db, pk, [chain[2], forged, chain[0]]))
    expect(done).toEqual([chain[2].id])
    const rows = await withEventDb((db) => getRows(db, [chain[2].id, chain[3].id]))
    expect(isSlim(rows[0])).toBe(false)
    expect(rows[0].chainN).toBe(2)
    expect(rows[0].seen).toContain(CANON)
    expect(isSlim(rows[1])).toBe(true)
    expect((await withEventDb((db) => checkChainRows(db, pk, { verify: true, canonical: CANON }))).bad).toEqual([])
  })
})
