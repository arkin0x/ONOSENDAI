/**
 * useFeats.test.ts - FEATS on the device (store/useFeats.ts): its counters move once per counted event, never during
 * a tutorial run; they are kept per identity and outlast a reload, a derez and a switch of identity; a second tab's
 * record is merged by the higher value; lifetime numbers earn their tiers quietly at the first check; nothing is sent.
 */

import 'fake-indexeddb/auto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { useCyberspace } from '../useCyberspace'
import { noteMining, resetMiningStats, setMiningDeps } from '../miningStats'
import { noteInventory, resetInventorySync, setInventoryDeps } from '../inventorySync'
import { FEATS_PREFIX, carriedNow, checkFeats, featsFor, flushFeats, markFeatsSeen, resetFeatsForTest, startFeats, sweptHash, useFeats } from '../useFeats'
import { kvGet, kvSet } from '../../lib/kvStore'
import { FEATS, NO_FEATS, earnedTier, featsUnseen, readFeats, writeFeats } from '../../lib/feats/feats'
import { carriedInto, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'

let n = 0
const fresh = (): string => (++n).toString(16).padStart(64, 'd')
const mining = new Map<string, string>()
const inventory = new Map<string, string>()
let tutorial = false
const publish = vi.fn(async () => ({ ok: false, reason: 'test' }))
const sign = vi.fn(async () => { throw new Error('no signer in a test') })

const as = (pk: string): void => { useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } }) }
const feat = (id: string) => FEATS.find((f) => f.id === id)!
const turn = (): Promise<void> => new Promise((r) => queueMicrotask(() => queueMicrotask(r)))
/** A reload: this page's memory is gone, the listeners are made again, the kept records are all there is. */
const reload = (): void => { resetFeatsForTest(); startFeats() }

beforeAll(() => {
  setMiningDeps({
    self: () => useCyberspace.getState().identity.pubkey, live: () => false, tutorial: () => tutorial, prefs: null, publish, sign,
    storage: { getItem: (k) => mining.get(k) ?? null, setItem: (k, v) => { mining.set(k, v) }, removeItem: (k) => { mining.delete(k) } },
  })
  setInventoryDeps({
    self: () => useCyberspace.getState().identity.pubkey, live: () => false,
    storage: { getItem: (k) => inventory.get(k) ?? null, setItem: (k, v) => { inventory.set(k, v) }, removeItem: (k) => { inventory.delete(k) } },
  })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB quirks under fake-indexeddb */ })
})
afterAll(() => { setMiningDeps(null); setInventoryDeps(null); resetInventorySync(); resetFeatsForTest() })
beforeEach(() => { tutorial = false; resetMiningStats(); resetFeatsForTest(); startFeats() })

describe('once per event', () => {
  it('a charge that goes off counts once, whatever it took, and a check or a draw in between counts nothing', async () => {
    const pk = fresh(); as(pk)
    for (let i = 0; i < 3; i++) noteMining({ type: 'charge' })
    noteMining({ type: 'detonate' })
    expect(featsFor(pk).n).toMatchObject({ blast0: 2, blasts: 1 })
    for (let i = 0; i < 50; i++) checkFeats()
    await turn()
    expect(featsFor(pk).n).toMatchObject({ blast0: 2, blasts: 1 })
    noteMining({ type: 'detonate' })
    noteMining({ type: 'blast', blocks: 40 })
    expect(feat('demolition').value(useFeats.getState().facts)).toBe(3)
    await turn()
    expect(feat('demolition').value(useFeats.getState().facts)).toBe(4)
  })
  it('nobody begins at zero: the charges placed before are the start, until one goes off here', async () => {
    const pk = fresh(); as(pk)
    for (let i = 0; i < 12; i++) noteMining({ type: 'charge' })
    await turn()
    expect(feat('demolition').value(useFeats.getState().facts)).toBe(12)
    expect(earnedTier(feat('demolition'), featsFor(pk))).toBe(1)
    noteMining({ type: 'charge' })
    noteMining({ type: 'detonate' })
    await turn()
    expect(feat('demolition').value(useFeats.getState().facts)).toBe(13)
    // Placed and not gone off: no longer counted.
    noteMining({ type: 'charge' })
    await turn()
    expect(feat('demolition').value(useFeats.getState().facts)).toBe(13)
  })
  it('a charge placed, seen by a check, then gone off is one charge, not two', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'charge' })
    await turn()
    expect(feat('demolition').value(useFeats.getState().facts)).toBe(1)
    noteMining({ type: 'detonate', burning: 0 })
    await turn()
    expect(featsFor(pk).n).toMatchObject({ blast0: 0, blasts: 1 })
    expect(feat('demolition').value(useFeats.getState().facts)).toBe(1)
    // Two burning at once: each counts as it goes off.
    noteMining({ type: 'charge' }); noteMining({ type: 'charge' })
    await turn()
    noteMining({ type: 'detonate', burning: 1 })
    noteMining({ type: 'detonate', burning: 0 })
    await turn()
    expect(feat('demolition').value(useFeats.getState().facts)).toBe(3)
  })
  it('a survey feeds the run once; the same chunk again does nothing', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'survey', chunk: 'a', rare: 1 })
    noteMining({ type: 'survey', chunk: 'b', rare: 2 })
    expect(featsFor(pk).n).toMatchObject({ run: 2, bestRun: 2, double: 2 })
    noteMining({ type: 'survey', chunk: 'b', rare: 2 })
    noteMining({ type: 'survey', chunk: 'a', rare: 0 })
    expect(featsFor(pk).n).toMatchObject({ run: 2, bestRun: 2 })
    noteMining({ type: 'survey', chunk: 'c', rare: 0 })
    expect(featsFor(pk).n).toMatchObject({ run: 0, bestRun: 2 })
    await turn()
    expect(earnedTier(feat('hot-streak'), featsFor(pk))).toBe(1)
    expect(earnedTier(feat('double-find'), featsFor(pk))).toBe(1)
  })
  it('a chunk mined out counts once, however often it is told', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'sweep', chunk: 'k1' })
    noteMining({ type: 'sweep', chunk: 'k1' })
    noteMining({ type: 'sweep', chunk: 'k2' })
    expect(featsFor(pk).n.sweeps).toBe(2)
    expect(featsFor(pk).swept).toEqual([sweptHash(pk, 'k1'), sweptHash(pk, 'k2')])
    expect(JSON.stringify(featsFor(pk))).not.toContain('k1')
  })
  it('nothing counts during a tutorial run', async () => {
    const pk = fresh(); as(pk)
    tutorial = true
    noteMining({ type: 'survey', chunk: 'a', rare: 3 })
    noteMining({ type: 'detonate' })
    noteMining({ type: 'sweep', chunk: 'a' })
    await turn()
    expect(featsFor(pk)).toEqual(NO_FEATS)
  })
  it('a charge gone off and a chunk mined out write nothing to MINING\'s record, and nothing is ever signed or published', async () => {
    const pk = fresh(); as(pk)
    const before = [...mining.entries()].map(([k, v]) => `${k}=${v}`).join('|')
    noteMining({ type: 'detonate' })
    noteMining({ type: 'sweep', chunk: 'z' })
    await turn()
    expect([...mining.entries()].map(([k, v]) => `${k}=${v}`).join('|')).toBe(before)
    expect(publish).not.toHaveBeenCalled()
    expect(sign).not.toHaveBeenCalled()
  })
})

describe('kept', () => {
  it('a reload: the counters, the run and the tiers go on from where they were', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'survey', chunk: 'a', rare: 1 })
    noteMining({ type: 'detonate' })
    noteMining({ type: 'sweep', chunk: 'a' })
    await turn()
    const was = featsFor(pk)
    expect(earnedTier(feat('clean-sweep'), was)).toBe(1)
    reload()
    expect(featsFor(pk)).toEqual(was)
    // The run goes on across the reload: the next new chunk with a rare block makes two in a row.
    noteMining({ type: 'survey', chunk: 'b', rare: 1 })
    noteMining({ type: 'detonate' })
    await turn()
    expect(featsFor(pk).n).toMatchObject({ run: 2, bestRun: 2, blasts: 2, sweeps: 1 })
    expect(featsFor(pk).earned['clean-sweep:1']).toBe(was.earned['clean-sweep:1'])
  })
  it('a derez: a new chain changes nothing here, and the chain\'s best length is kept', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'survey', chunk: 'a', rare: 1 })
    kvSet(FEATS_PREFIX + pk, writeFeats({ ...featsFor(pk), n: { ...featsFor(pk).n, chain: 250, hoard: 77 } }))
    reload()
    await turn()
    expect(earnedTier(feat('chain'), featsFor(pk))).toBe(2)
    // Derezzed: the chain starts again from a spawn.
    useCyberspace.setState({ events: [] })
    await turn()
    expect(featsFor(pk).n).toMatchObject({ chain: 250, hoard: 77, run: 1, bestRun: 1 })
    expect(earnedTier(feat('chain'), featsFor(pk))).toBe(2)
  })
  it('a switch of identity: each has its own, and coming back finds it', async () => {
    const a = fresh(); const b = fresh()
    as(a)
    noteMining({ type: 'survey', chunk: 'a', rare: 1 })
    noteMining({ type: 'detonate' })
    await turn()
    const mine = featsFor(a)
    as(b)
    await turn()
    expect(useFeats.getState().owner).toBe(b)
    expect(useFeats.getState().progress).toEqual(NO_FEATS)
    noteMining({ type: 'sweep', chunk: 'a' })
    await turn()
    expect(featsFor(b).n).toMatchObject({ sweeps: 1, blasts: 0, run: 0 })
    as(a)
    await turn()
    expect(useFeats.getState().progress).toEqual(mine)
    expect(readFeats(kvGet(FEATS_PREFIX + a))).toEqual(mine)
    expect(readFeats(kvGet(FEATS_PREFIX + b)).n.sweeps).toBe(1)
  })
  it('counted for the identity it happened to, not the one on screen', () => {
    const a = fresh(); const b = fresh()
    as(a)
    noteMining({ type: 'detonate' }, b)
    expect(featsFor(b).n.blasts).toBe(1)
    expect(featsFor(a).n.blasts).toBe(0)
  })
})

describe('two tabs', () => {
  it('counts on from what the other tab stored, and merges by the higher value, never the sum', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'detonate' })
    noteMining({ type: 'detonate' })
    // The other tab, which read 2, counted three more and stored 5, with a chunk of its own swept and a higher hoard.
    const other = featsFor(pk)
    kvSet(FEATS_PREFIX + pk, writeFeats({ ...other, n: { ...other.n, blasts: 5, hoard: 900, sweeps: 1 }, swept: ['ff'] }))
    noteMining({ type: 'detonate' })
    expect(featsFor(pk).n).toMatchObject({ blasts: 6, hoard: 900, sweeps: 1 })
    // An older copy arriving late never lowers anything, and is never added.
    kvSet(FEATS_PREFIX + pk, writeFeats({ ...other, n: { ...other.n, blasts: 2 } }))
    checkFeats()
    noteMining({ type: 'sweep', chunk: 'q' })
    expect(featsFor(pk).n).toMatchObject({ blasts: 6, hoard: 900, sweeps: 2 })
    expect(readFeats(kvGet(FEATS_PREFIX + pk)).n).toMatchObject({ blasts: 6, hoard: 900, sweeps: 2 })
  })
})

describe('lifetime numbers and the high marks', () => {
  it('numbers already past a tier earn it at the first check, behind one dot that goes when BADGES is seen', async () => {
    const pk = fresh(); as(pk)
    for (let i = 0; i < 120; i++) noteMining({ type: 'missile' })
    for (let i = 0; i < 10; i++) noteMining({ type: 'compile' })
    reload()
    await turn()
    const p = featsFor(pk)
    expect(earnedTier(feat('salvo'), p)).toBe(1)
    expect(earnedTier(feat('compiled'), p)).toBe(1)
    expect(featsUnseen(p)).toBe(true)
    await new Promise((r) => setTimeout(r, 1100))
    markFeatsSeen()
    expect(featsUnseen(featsFor(pk))).toBe(false)
    expect(useFeats.getState().progress.seen).toBeGreaterThan(0)
  })
  it('HOARD starts at what is carried and keeps the most ever carried', async () => {
    const pk = fresh(); as(pk)
    let inv: Inventory = emptyInventory()
    for (let i = 0; i < 30; i++) { const next = carriedInto(inv, 1); noteInventory(pk, inv, next); inv = next }
    await vi.waitFor(() => expect(carriedNow(pk)).toBe(30))
    checkFeats()
    expect(featsFor(pk).n.hoard).toBe(30)
    // Spent: the mark stays.
    const spent: Inventory = { ...inv, counts: { ...inv.counts, 1: 5 } }
    noteInventory(pk, inv, spent)
    await vi.waitFor(() => expect(carriedNow(pk)).toBe(5))
    checkFeats()
    expect(featsFor(pk).n.hoard).toBe(30)
    flushFeats()
    reload()
    expect(featsFor(pk).n.hoard).toBe(30)
  })
})
