/**
 * featsSync.test.ts - FEATS between devices (store/useFeats.ts, lib/feats/feats.ts ridersOf): its numbers ride in
 * MINING's sealed record only when that record is written anyway; a second device reads them back by the higher value
 * and adds the other device's counts to its own; two copies never add up; names a still newer version wrote are kept;
 * and a client that knows none of these names (lib/miningRecord.ts, the file as v2 has it, with no rider registered:
 * exactly v2's noteMining) reads, merges, counts on and writes the record without losing one of them.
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
import { MINING_PREFIX, localFor, miningRecordFor, noteMining, resetMiningStats, setMiningDeps } from '../miningStats'
import { resetInventorySync, setInventoryDeps } from '../inventorySync'
import { FEATS_PREFIX, checkFeats, featsFor, resetFeatsForTest, startFeats, useFeats } from '../useFeats'
import { kvRemove, kvSet } from '../../lib/kvStore'
import { FEATS, NO_FEATS, RIDE_BESTS, RIDE_COUNTS, adoptRiders, earnedTier, elsewhereOf, mergeFeats, ridersOf, writeFeats, type FeatProgress } from '../../lib/feats/feats'
import { decodeRecord, emptyRecord, encodeRecord, mergeRecords, newDeviceId, type MiningRecord } from '../../lib/miningRecord'

let n = 0
const fresh = (): string => (++n).toString(16).padStart(64, 'f')
/** This device's MINING storage: swapped for another map to be another device. */
let mining = new Map<string, string>()
const inventory = new Map<string, string>()
const publish = vi.fn(async () => ({ ok: false, reason: 'test' }))
const sign = vi.fn(async () => { throw new Error('no signer in a test') })

const as = (pk: string): void => { useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } }) }
const feat = (id: string) => FEATS.find((f) => f.id === id)!
const turn = (): Promise<void> => new Promise((r) => queueMicrotask(() => queueMicrotask(r)))
const value = (id: string): number => feat(id).value(useFeats.getState().facts)
const withN = (nn: Partial<FeatProgress['n']>, more: Partial<FeatProgress> = {}): FeatProgress => ({ ...NO_FEATS, ...more, n: { ...NO_FEATS.n, ...nn } })

/** Another device of the same player: nothing of this one's on it but what `rec`, read from the relay, holds. */
function otherDevice(pk: string, rec: MiningRecord | null): void {
  mining = new Map()
  kvRemove(FEATS_PREFIX + pk)
  resetMiningStats()
  resetFeatsForTest()
  if (rec) {
    const local = localFor(pk)
    mining.set(MINING_PREFIX + pk, JSON.stringify({ ...local, rec: mergeRecords(local.rec, rec) }))
  }
  startFeats()
}

/** What a device would put on the relay, and what another reads from it. */
const overTheRelay = (pk: string): MiningRecord => decodeRecord(encodeRecord(miningRecordFor(pk)))

beforeAll(() => {
  setMiningDeps({
    self: () => useCyberspace.getState().identity.pubkey, live: () => false, tutorial: () => false, prefs: null, publish, sign,
    storage: { getItem: (k) => mining.get(k) ?? null, setItem: (k, v) => { mining.set(k, v) }, removeItem: (k) => { mining.delete(k) } },
  })
  setInventoryDeps({
    self: () => useCyberspace.getState().identity.pubkey, live: () => false,
    storage: { getItem: (k) => inventory.get(k) ?? null, setItem: (k, v) => { inventory.set(k, v) }, removeItem: (k) => { inventory.delete(k) } },
  })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB quirks under fake-indexeddb */ })
})
afterAll(() => { setMiningDeps(null); setInventoryDeps(null); resetInventorySync(); resetFeatsForTest() })
beforeEach(() => { mining = new Map(); resetMiningStats(); resetFeatsForTest(); startFeats(); publish.mockClear(); sign.mockClear() })

describe('riding in MINING\'s record', () => {
  it('goes in only when the record is written for something counted anyway: never a write or a signature of its own', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'charge' })
    const real = localFor(pk).real
    const text = mining.get(MINING_PREFIX + pk)
    // A charge gone off and a chunk swept count here, and MINING's record is not touched for them.
    noteMining({ type: 'detonate' })
    noteMining({ type: 'sweep', chunk: 'k1' })
    await turn()
    expect(featsFor(pk).n).toMatchObject({ blasts: 1, sweeps: 1 })
    expect(mining.get(MINING_PREFIX + pk)).toBe(text)
    expect(localFor(pk).real).toBe(real)
    // The next thing MINING counts carries them.
    noteMining({ type: 'blast', blocks: 9 })
    const rec = miningRecordFor(pk)
    const own = rec.devices[localFor(pk).device]
    expect(own.c[RIDE_COUNTS.blasts]).toBe(1)
    expect(own.c[RIDE_COUNTS.sweeps]).toBe(1)
    expect(own.c[RIDE_COUNTS.from]).toBe(1)
    expect(localFor(pk).real).toBe(real + 1)
    expect(sign).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })
  it('a survey\'s own run and double find ride in the write that counts that survey', () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'survey', chunk: 'a', rare: 2 })
    noteMining({ type: 'survey', chunk: 'b', rare: 1 })
    expect(miningRecordFor(pk).best).toMatchObject({ [RIDE_BESTS.run]: 2, [RIDE_BESTS.double]: 2 })
  })
  it('whole numbers only, a zero left out, and never one of MINING\'s own names', () => {
    expect(ridersOf(NO_FEATS)).toEqual({ c: {}, best: {} })
    const r = ridersOf(withN({ blasts: 3, sweeps: 0, bestRun: 2, double: 0, hoard: 1200, chain: 431.9, blast0: 0 }, { begun: true }))
    expect(r).toEqual({ c: { blasts: 3, blastFrom: 1 }, best: { featRun: 2, featHoard: 1200, featChain: 431 } })
    expect(Object.keys(r.best)).not.toContain('streak')
  })
})

describe('a second device', () => {
  it('a player who changes phones does not start over', async () => {
    const pk = fresh(); as(pk)
    // The first phone: 12 charges placed, 3 gone off since counting began, two chunks swept, a run of 3, a double find, a hoard, a chain.
    for (let i = 0; i < 12; i++) noteMining({ type: 'charge' })
    for (let i = 0; i < 3; i++) noteMining({ type: 'detonate' })
    noteMining({ type: 'sweep', chunk: 'k1' }); noteMining({ type: 'sweep', chunk: 'k2' })
    kvSet(FEATS_PREFIX + pk, writeFeats({ ...featsFor(pk), n: { ...featsFor(pk).n, hoard: 120000, chain: 2500.5 } }))
    resetFeatsForTest(); startFeats()
    for (const c of ['a', 'b', 'c']) noteMining({ type: 'survey', chunk: c, rare: c === 'b' ? 2 : 1 })
    await turn()
    const first = Object.fromEntries(FEATS.map((f) => [f.id, value(f.id)]))
    expect(first).toMatchObject({ 'clean-sweep': 2, 'double-find': 2, 'hot-streak': 3, demolition: 14, hoard: 120000, chain: 2500 })
    const relay = overTheRelay(pk)

    // The new phone, with nothing but what the relay holds.
    otherDevice(pk, relay)
    await turn()
    const second = Object.fromEntries(FEATS.map((f) => [f.id, value(f.id)]))
    expect(second).toEqual(first)
    expect(earnedTier(feat('hoard'), featsFor(pk))).toBe(2)
    expect(earnedTier(feat('chain'), featsFor(pk))).toBe(3)
    // What it brought is kept on the new phone itself.
    expect(featsFor(pk).n).toMatchObject({ hoard: 120000, bestRun: 3, double: 2, blasts: 0, sweeps: 0 })
    // The first phone's start and counts stay the first phone's: this one has not begun its own.
    expect(featsFor(pk).begun).toBe(false)

    // It counts on: one more charge gone off and one more chunk swept here are added to the first phone's, never over them.
    noteMining({ type: 'charge' })
    noteMining({ type: 'detonate' })
    noteMining({ type: 'sweep', chunk: 'k9' })
    noteMining({ type: 'blast', blocks: 4 })
    await turn()
    expect(value('demolition')).toBe(15)
    expect(value('clean-sweep')).toBe(3)
    const both = overTheRelay(pk)
    expect(Object.values(both.devices).map((d) => d.c[RIDE_COUNTS.blasts]).sort()).toEqual([1, 3])
  })
  it('two copies merge by the higher value of each number, never their sum', () => {
    const dev = newDeviceId()
    const a: MiningRecord = { ...emptyRecord(), devices: { [dev]: { c: { blasts: 3, sweeps: 1, blastFrom: 8 }, k: {}, u: 5 } }, best: { featHoard: 500, featRun: 2 } }
    const b: MiningRecord = { ...emptyRecord(), devices: { [dev]: { c: { blasts: 5, sweeps: 1 }, k: {}, u: 9 } }, best: { featHoard: 900, featRun: 2, featChain: 40 } }
    const m = mergeRecords(a, b)
    expect(m.devices[dev].c).toMatchObject({ blasts: 5, sweeps: 1, blastFrom: 8 })
    expect(m.best).toMatchObject({ featHoard: 900, featRun: 2, featChain: 40 })
    expect(mergeRecords(m, a)).toEqual(m)
    // Read in here by the higher value too, and the same record read twice changes nothing more.
    const p = adoptRiders(withN({ hoard: 700, bestRun: 3 }), m.best)
    expect(p.n).toMatchObject({ hoard: 900, bestRun: 3, chain: 40, blast0: 0 })
    expect(p.begun).toBe(false)
    // This device's own start and counts come back only from its own entry.
    const mine = adoptRiders(NO_FEATS, {}, m.devices[dev].c)
    expect(mine.n).toMatchObject({ blast0: 7, blasts: 5, sweeps: 1 })
    expect(mine.begun).toBe(true)
    expect(adoptRiders(p, m.best)).toBe(p)
    // Another device's counts are its own: added to this one's, and this device's own entry never counted twice.
    expect(elsewhereOf(m.devices, 'not-this-one')).toEqual({ blasts: 12, sweeps: 1 })
    // A device that does not count its own yet adds the charges it placed.
    expect(elsewhereOf({ old: { c: { charges: 9 } }, ...m.devices }, 'not-this-one')).toEqual({ blasts: 21, sweeps: 1 })
    expect(elsewhereOf(m.devices, dev)).toEqual({ blasts: 0, sweeps: 0 })
  })
  it('each phone starts from its own charges: the same charge is never counted on both, whichever starts or syncs first', async () => {
    const pk = fresh(); as(pk)
    // Phone A: 50 placed before counting began, then 30 more placed and gone off.
    for (let i = 0; i < 50; i++) noteMining({ type: 'charge' })
    for (let i = 0; i < 30; i++) { noteMining({ type: 'charge' }); noteMining({ type: 'detonate' }) }
    noteMining({ type: 'mine', kind: 1 })
    await turn()
    expect(value('demolition')).toBe(80)
    // Phone B reads A's record and sets off 20 of its own.
    otherDevice(pk, overTheRelay(pk))
    for (let i = 0; i < 20; i++) { noteMining({ type: 'charge' }); noteMining({ type: 'detonate' }) }
    noteMining({ type: 'mine', kind: 1 })
    await turn()
    expect(value('demolition')).toBe(100)
  })
  it('MINING gives this device a new id while its FEATS record is still here: the old id\'s counts come back from the relay and nothing is counted twice', async () => {
    const pk = fresh(); as(pk)
    for (let i = 0; i < 12; i++) noteMining({ type: 'charge' })
    for (let i = 0; i < 3; i++) noteMining({ type: 'detonate' })
    noteMining({ type: 'sweep', chunk: 'k1' }); noteMining({ type: 'sweep', chunk: 'k2' })
    noteMining({ type: 'mine', kind: 1 })
    await turn()
    const old = localFor(pk).device
    expect(featsFor(pk).dev).toBe(old)
    expect([value('demolition'), value('clean-sweep')]).toEqual([14, 2])
    const relay = overTheRelay(pk)
    // MINING's copy on the device does not read: a new id. The FEATS record stays as it was kept.
    mining = new Map()
    resetMiningStats()
    resetFeatsForTest(); startFeats()
    const local = localFor(pk)
    expect(local.device).not.toBe(old)
    mining.set(MINING_PREFIX + pk, JSON.stringify({ ...local, rec: mergeRecords(local.rec, relay) }))
    noteMining({ type: 'mine', kind: 1 })
    await turn()
    expect(featsFor(pk).dev).toBe(local.device)
    expect([value('demolition'), value('clean-sweep')]).toEqual([14, 2])
    const after = overTheRelay(pk)
    expect(after.devices[old].c).toMatchObject({ blasts: 3, sweeps: 2, blastFrom: 12 })
    expect(after.devices[local.device].c.blasts).toBeUndefined()
    expect(after.devices[local.device].c.sweeps).toBeUndefined()
    // And it counts on under the new id.
    noteMining({ type: 'charge' }); noteMining({ type: 'detonate' }); noteMining({ type: 'mine', kind: 1 })
    await turn()
    expect(value('demolition')).toBe(15)
    // Another tab's copy still under the old id never brings the old counts back.
    expect(mergeFeats(featsFor(pk), { ...featsFor(pk), dev: old, begun: true, n: { ...featsFor(pk).n, blasts: 3, blast0: 11, sweeps: 2 } }, local.device).n).toMatchObject({ blasts: 1, blast0: 0, sweeps: 0 })
  })
  it('a device whose FEATS record was lost counts on from what it had written', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'charge' })
    noteMining({ type: 'detonate' }); noteMining({ type: 'detonate' })
    noteMining({ type: 'blast', blocks: 2 })
    await turn()
    kvRemove(FEATS_PREFIX + pk)
    resetFeatsForTest(); startFeats()
    await turn()
    expect(featsFor(pk).n).toMatchObject({ blasts: 2, blast0: 0 })
    expect(value('demolition')).toBe(2)
  })
})

describe('other versions of the app', () => {
  it('a client that knows none of these names reads the record, merges it, counts on and writes it, and loses none', () => {
    const pk = fresh(); as(pk)
    // This version, on the player's new phone.
    noteMining({ type: 'charge' })
    noteMining({ type: 'detonate' })
    noteMining({ type: 'sweep', chunk: 'k1' })
    kvSet(FEATS_PREFIX + pk, writeFeats({ ...featsFor(pk), n: { ...featsFor(pk).n, hoard: 4321, chain: 77, bestRun: 2, double: 3 } }))
    resetFeatsForTest(); startFeats()
    noteMining({ type: 'blast', blocks: 5 })
    const written = overTheRelay(pk)
    const newPhone = Object.keys(written.devices)[0]
    expect(written.devices[newPhone].c).toMatchObject({ blasts: 1, sweeps: 1, blastFrom: 1 })
    expect(written.best).toMatchObject({ featHoard: 4321, featChain: 77, featRun: 2, featDouble: 3 })

    // The old phone, still on today's app: no FEATS at all (no listener, no rider), its own MINING numbers, and the
    // relay's record read in as MINING reads it.
    mining = new Map()
    resetMiningStats()
    resetFeatsForTest()
    noteMining({ type: 'mine', kind: 1 })
    const old = localFor(pk)
    mining.set(MINING_PREFIX + pk, JSON.stringify({ ...old, rec: mergeRecords(old.rec, written) }))
    // It counts on and writes over the record.
    noteMining({ type: 'mine', kind: 1 })
    noteMining({ type: 'survey', chunk: 'z' })
    noteMining({ type: 'charge' })
    const after = overTheRelay(pk)
    expect(Object.keys(after.devices)).toHaveLength(2)
    expect(after.devices[newPhone].c).toMatchObject({ blasts: 1, sweeps: 1, blastFrom: 1, charges: 1 })
    expect(after.best).toMatchObject({ featHoard: 4321, featChain: 77, featRun: 2, featDouble: 3 })
    expect(after.devices[old.device].c).toMatchObject({ mined: 2, surveys: 1, charges: 1 })
    expect(after.devices[old.device].c[RIDE_COUNTS.blasts]).toBeUndefined()
    // And the other way round: the old phone's older copy arriving after never lowers them.
    expect(mergeRecords(after, decodeRecord(encodeRecord(old.rec))).best).toMatchObject({ featHoard: 4321, featChain: 77 })
  })
  it('counters and bests a still newer version wrote are kept by this one, beside its own, across a reload', async () => {
    const pk = fresh(); as(pk)
    noteMining({ type: 'mine', kind: 1 })
    const local = localFor(pk)
    const later = newDeviceId()
    const fromLater: MiningRecord = {
      ...emptyRecord(),
      devices: { [later]: { c: { blasts: 4, blastFrom: 1, someNewCount: 9 }, k: {}, u: 3 } },
      best: { featHoard: 50, someNewBest: 12 },
    }
    mining.set(MINING_PREFIX + pk, JSON.stringify({ ...local, rec: mergeRecords(local.rec, decodeRecord(encodeRecord(fromLater))) }))
    kvSet(FEATS_PREFIX + pk, writeFeats(withN({ hoard: 80 })))
    resetFeatsForTest(); startFeats()
    noteMining({ type: 'detonate' })
    noteMining({ type: 'mine', kind: 1 })
    await turn()
    const out = overTheRelay(pk)
    expect(out.devices[later].c).toMatchObject({ blasts: 4, blastFrom: 1, someNewCount: 9 })
    expect(out.best).toMatchObject({ someNewBest: 12, featHoard: 80 })
    expect(out.devices[local.device].c).toMatchObject({ mined: 2, blasts: 1 })
    checkFeats()
    expect(value('demolition')).toBe(5)
  })
})
