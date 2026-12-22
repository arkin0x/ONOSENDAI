/**
 * carriedFieldsReload.test.ts - fields from newer versions are passed on unchanged through the stores themselves:
 * the record as the device keeps it (store/miningStats.ts, store/inventorySync.ts) is read back after a reload with
 * those fields where they were, and MINING, counting on and keeping it again, leaves them so at every reload.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useCyberspace } from '../useCyberspace'
import { MINING_PREFIX, localFor, miningRecordFor, noteMining, resetMiningStats, setMiningDeps } from '../miningStats'
import { INVENTORY_PREFIX, localFor as inventoryLocalFor, resetInventorySync, setInventoryDeps } from '../inventorySync'
import { decodeRecord, emptyRecord, encodeRecord, mergeRecords, type MiningRecord } from '../../lib/miningRecord'
import * as inventory from '../../lib/inventoryRecord'

const PK = 'c'.repeat(64)
const OTHER = '00112233aabbccdd'
const newer = { seasons: [1, 2], ship: { hull: 'aurora' } }
const newerDevice = { charge: 'full' }
const mining = new Map<string, string>()
const inv = new Map<string, string>()

beforeAll(() => {
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: PK } })
  setMiningDeps({
    self: () => PK, live: () => false, tutorial: () => false, prefs: null,
    publish: async () => ({ ok: false, reason: 'test' }), sign: async () => { throw new Error('no signer in a test') },
    storage: { getItem: (k) => mining.get(k) ?? null, setItem: (k, v) => { mining.set(k, v) }, removeItem: (k) => { mining.delete(k) } },
  })
  setInventoryDeps({ self: () => PK, live: () => false, storage: { getItem: (k) => inv.get(k) ?? null, setItem: (k, v) => { inv.set(k, v) }, removeItem: (k) => { inv.delete(k) } } })
})
afterAll(() => { setMiningDeps(null); setInventoryDeps(null); resetMiningStats(); resetInventorySync() })
beforeEach(() => { mining.clear(); inv.clear(); resetMiningStats(); resetInventorySync() })

describe('across reloads', () => {
  it('MINING counts on and keeps the record at every reload; a newer version\'s fields go to the relay as they came', () => {
    const fromRelay: MiningRecord = decodeRecord(encodeRecord({
      ...emptyRecord(), devices: { [OTHER]: { c: { mined: 4, quarries: 7 }, k: {}, u: 1_790_000_000, x: newerDevice } }, best: { depth: 40 }, x: newer,
    }))
    noteMining({ type: 'mine', kind: 1 })
    const local = localFor(PK)
    mining.set(MINING_PREFIX + PK, JSON.stringify({ ...local, rec: mergeRecords(local.rec, fromRelay) }))
    for (let reload = 1; reload <= 4; reload++) {
      // A reload: nothing in memory, the device's copy read again; then something counted, and the record kept.
      resetMiningStats()
      noteMining({ type: 'mine', kind: 1 })
      const rec = miningRecordFor(PK)
      expect(rec.x).toEqual(newer)
      expect(rec.devices[OTHER].x).toEqual(newerDevice)
      const wire = decodeRecord(encodeRecord(rec))
      expect(wire.x).toEqual(newer)
      expect(wire.devices[OTHER]).toEqual(fromRelay.devices[OTHER])
      expect(wire.best.depth).toBe(40)
      expect(wire.devices[local.device].c.mined).toBe(1 + reload)
      // As kept on the device: the carrier holds the fields themselves, never another carrier.
      const kept = JSON.parse(mining.get(MINING_PREFIX + PK)!) as { rec: { x: Record<string, unknown>; devices: Record<string, { x?: Record<string, unknown> }> } }
      expect(kept.rec.x).toEqual(newer)
      expect(kept.rec.devices[OTHER].x).toEqual(newerDevice)
    }
  })
  it('a MINING record the device kept wrapped by the earlier fault is read back whole', () => {
    noteMining({ type: 'mine', kind: 1 })
    const local = localFor(PK)
    const rec = { ...local.rec, x: { x: { x: newer } }, devices: { ...local.rec.devices, [OTHER]: { c: { mined: 4 }, k: {}, u: 1_790_000_000, x: { x: newerDevice } } } }
    mining.set(MINING_PREFIX + PK, JSON.stringify({ ...local, rec }))
    resetMiningStats()
    expect(miningRecordFor(PK).x).toEqual(newer)
    expect(miningRecordFor(PK).devices[OTHER].x).toEqual(newerDevice)
  })
  it('the inventory record the device kept is read back with a newer version\'s things as they were, wrapped or not', () => {
    const fromRelay = inventory.decodeRecord(inventory.encodeRecord({
      ...inventory.emptyRecord(), devices: { [OTHER]: { a: { 1: 30, starmap: 1 }, s: {}, u: 1_790_000_000, x: newerDevice } }, tools: { sextant: 1_789_000_000 }, x: newer,
    }))
    const base = inventoryLocalFor(PK)
    for (const rec of [fromRelay, { ...fromRelay, x: { x: { x: newer } }, devices: { [OTHER]: { ...fromRelay.devices[OTHER], x: { x: newerDevice } } } }]) {
      inv.set(INVENTORY_PREFIX + PK, JSON.stringify({ ...base, rec }))
      resetInventorySync()
      const back = inventoryLocalFor(PK).rec
      expect(back).toEqual(fromRelay)
      expect(inventory.encodeRecord(back)).toBe(inventory.encodeRecord(fromRelay))
    }
  })
})
