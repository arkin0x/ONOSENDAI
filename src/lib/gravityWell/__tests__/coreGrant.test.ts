/**
 * coreGrant.test.ts - Singularity cores to test gravity wells with, on preview builds only (owner, 2026-12-18: "give
 * me a singularity core to test with by default"; lib/terrain/terrainDb.ts withCoreGrant). On a preview the cores
 * held are topped up to 32 on each load, marked as test cores, and never counted in the synced inventory record, so
 * none follows your identity to production. While any are held a well takes test cores only (never a mix with your
 * own) and is a test well (store/wellTest.ts), whose pick-up gives test cores back; a well of a bag gives your own
 * back, always. Test cores are never more than the cores held. On the production host, and on a production deployment's own address, there is no grant at all, and any test cores read
 * back are taken out of the count.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { CORE_BLOCK } from '../wellRules'
import {
  CORE_GRANT, coresBack, coresSpent, emptyInventory, realCoresOf, testCoresOf, tidyInventory, wellCoresOf, withCoreGrant, withTestCoresClamped, type Inventory,
} from '../../terrain/terrainDb'
import { deltaFromInventory, deltaOf, emptyRecord, inventoryFrom, totalsOf, withDelta } from '../../inventoryRecord'
import { newDeviceId } from '../../miningRecord'

/** A Vercel preview deployment of the app. */
function onPreview(): void {
  vi.stubGlobal('location', { hostname: 'onosendai-git-feat-gravity-well.vercel.app', search: '' })
  vi.stubEnv('DEV', false)
  vi.stubEnv('VITE_VERCEL_ENV', 'preview')
}
/** www.onosendai.tech, or production's own *.vercel.app address: no grant there, in any build. */
function onProduction(host = 'www.onosendai.tech'): void {
  vi.stubGlobal('location', { hostname: host, search: '' })
  vi.stubEnv('DEV', false)
  vi.stubEnv('VITE_VERCEL_ENV', 'production')
}

const withCores = (n: number, extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), counts: n > 0 ? { [CORE_BLOCK]: n } : {}, ...extra })

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('on a preview build', () => {
  it('tops the cores held up to 32 on each load, on the bar, the added ones marked as test cores', () => {
    onPreview()
    const none = withCoreGrant(emptyInventory())
    expect(none.counts[CORE_BLOCK]).toBe(CORE_GRANT)
    expect(none.testCores).toBe(CORE_GRANT)
    expect(none.hotbar).toContain(CORE_BLOCK)
    // Five of your own: 27 more, as test cores.
    const five = withCoreGrant(withCores(5))
    expect(five.counts[CORE_BLOCK]).toBe(32)
    expect(testCoresOf(five)).toBe(27)
    expect(realCoresOf(five)).toBe(5)
    // 32 or more held: nothing added.
    const plenty = withCores(40)
    expect(withCoreGrant(plenty)).toBe(plenty)
    // Spent, then loaded again: topped back up.
    const spent = coresSpent(none, 8, true)
    expect(spent.counts[CORE_BLOCK]).toBe(24)
    expect(withCoreGrant(spent).counts[CORE_BLOCK]).toBe(32)
    expect(withCoreGrant(spent).testCores).toBe(32)
  })

  it('the test cores are never counted in the synced inventory record', () => {
    onPreview()
    const mine = withCores(5)
    const granted = withCoreGrant(mine)
    // The top-up itself: no change to the record.
    const d = deltaOf(mine, granted)
    expect(d.add[String(CORE_BLOCK)]).toBeUndefined()
    expect(d.spend[String(CORE_BLOCK)]).toBeUndefined()
    // A first sync of this device: only your own five.
    expect(deltaFromInventory(granted).add[String(CORE_BLOCK)]).toBe(5)
    // A well placed from test cores, and picked up again: nothing for the record either way.
    const placed = coresSpent(granted, 16, true)
    expect(realCoresOf(placed)).toBe(5)
    expect(deltaOf(granted, placed).spend[String(CORE_BLOCK)]).toBeUndefined()
    const back = coresBack(placed, 16, true)
    expect(back.counts[CORE_BLOCK]).toBe(32)
    expect(deltaOf(placed, back).add[String(CORE_BLOCK)]).toBeUndefined()
    // The record's totals shown back: your own five, the test cores on top, the record itself untouched by them.
    const rec = withDelta(emptyRecord(), newDeviceId(), deltaFromInventory(granted), 1_800_000_000)
    expect(totalsOf(rec)[String(CORE_BLOCK)]).toBe(5)
    expect(inventoryFrom(granted, rec).counts[CORE_BLOCK]).toBe(32)
  })

  it('while test cores are held a well takes those only, never a mix with your own', () => {
    onPreview()
    const granted = withCoreGrant(withCores(5))
    // The card's most: the 27 test cores, not the 32 held.
    expect(wellCoresOf(granted)).toBe(27)
    // Asked for more than the test cores: only those go, your own five untouched.
    const all = coresSpent(granted, 32, true)
    expect(realCoresOf(all)).toBe(5)
    expect(testCoresOf(all)).toBe(0)
    expect(all.testCores).toBeUndefined()
    expect(deltaOf(granted, all).spend[String(CORE_BLOCK)]).toBeUndefined()
    // None left: a well takes your own again (and publishes).
    expect(wellCoresOf(all)).toBe(5)
  })

  it('a well of a bag picked up gives your own cores back, credited to the record, test cores held or not', () => {
    onPreview()
    const granted = withCoreGrant(withCores(5))
    const back = coresBack(granted, 16, false)
    expect(realCoresOf(back)).toBe(21)
    expect(testCoresOf(back)).toBe(27)
    expect(deltaOf(granted, back).add[String(CORE_BLOCK)]).toBe(16)
  })

  it('test cores never more than the cores held, on every read, and a stale count never turns your own into test cores', () => {
    onPreview()
    // A row whose test cores outnumber the cores held (cores taken another way): clamped.
    const stale = withCores(10, { testCores: 32 })
    expect(testCoresOf(stale)).toBe(10)
    expect(withTestCoresClamped(stale).testCores).toBe(10)
    expect(withCoreGrant(stale).testCores).toBe(32)
    expect(realCoresOf(withCoreGrant(stale))).toBe(0)
    // Your own cores back onto that stale row stay your own.
    const back = coresBack(stale, 8, false)
    expect(testCoresOf(back)).toBe(10)
    expect(realCoresOf(back)).toBe(8)
    expect(tidyInventory(JSON.parse(JSON.stringify(stale))).testCores).toBe(10)
  })
})

describe('on production: no grant, ever', () => {
  for (const host of ['www.onosendai.tech', 'onosendai.tech', 'onosendai.vercel.app']) {
    it(`${host}: nothing is granted, and the inventory is exactly as it was`, () => {
      onProduction(host)
      const empty = emptyInventory()
      expect(withCoreGrant(empty)).toBe(empty)
      const five = withCores(5)
      expect(withCoreGrant(five)).toBe(five)
      // Spending and picking up are your own cores only, every one counted, as before.
      expect(wellCoresOf(five)).toBe(5)
      const placed = coresSpent(five, 4, false)
      expect(placed.testCores).toBeUndefined()
      expect(deltaOf(five, placed).spend[String(CORE_BLOCK)]).toBe(4)
      const back = coresBack(placed, 4, false)
      expect(back.counts).toEqual(five.counts)
      expect(back.testCores).toBeUndefined()
      expect(deltaOf(placed, back).add[String(CORE_BLOCK)]).toBe(4)
    })
  }

  it('test cores read back on production (a copied row) are taken out of the count, and never synced', () => {
    onProduction()
    const row = withCores(32, { testCores: 27 })
    const read = tidyInventory(JSON.parse(JSON.stringify(row)))
    expect(read.counts[CORE_BLOCK]).toBe(5)
    expect(read.testCores).toBeUndefined()
    expect(withCoreGrant(row)).toEqual(withCores(5))
  })
})
