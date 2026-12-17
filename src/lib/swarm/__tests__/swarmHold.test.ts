/**
 * swarmHold.test.ts - on a preview origin where the swarm grant is on, or
 * ever was, or where an earlier build left a strike's destroyed cell on the
 * device (an untagged destroyed cell, one tagged grant, or the grant's aiming
 * wall), nothing of this device's own is published: TERRAIN's layers, the
 * inventory record and the MINING record all read LIVE as off, while the LIVE
 * switch itself still switches (review of #1301, H1). Elsewhere nothing is held.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const host = vi.hoisted(() => ({ preview: true }))
vi.mock('../../blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../blueprint/devGrant')>()), previewHost: () => host.preview }))
vi.mock('../../relay', () => ({
  CYBERSPACE_RELAY: 'wss://relay.test', publishMany: vi.fn(async () => ({ ok: true })), publish: vi.fn(async () => ({ ok: true })),
  publishOnceTo: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryChecked: vi.fn(async () => ({ events: [] })),
  relaySet: () => ['wss://relay.test'], subscribe: () => () => {},
}))

import { markSwarmHeld, scanSwarmLeftovers, setSwarmGrantForTest, swarmHeld } from '../swarmGrant'
import { META, destroyedKey, openTerrainDb, readDestroyed, readDestroyedRow, swarmWallKey, writeDestroyed, writeSwarmWall } from '../../terrain/terrainDb'
import { putMany, request } from '../../idb'
import { liveShareDeps } from '../../../store/terrainShareLive'
import { useCyberspace } from '../../../store/useCyberspace'

const HELD_KEY = 'onosendai:swarm-held'

beforeEach(() => {
  host.preview = true
  localStorage.removeItem(HELD_KEY)
  setSwarmGrantForTest(false, false, { scanned: false })
  useCyberspace.setState({ live: true })
})

describe('the hold on a preview that held the swarm grant', () => {
  it('until the look for leftovers is done, a preview host holds; with nothing kept, it lets go', async () => {
    expect(swarmHeld()).toBe(true)
    expect(liveShareDeps().live()).toBe(false)
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(false)
    expect(liveShareDeps().live()).toBe(true)
    // LIVE off is still off.
    useCyberspace.setState({ live: false })
    expect(liveShareDeps().live()).toBe(false)
  })

  it('the grant on holds; taken away (?swarm=0), the hold stays for good on this origin', () => {
    setSwarmGrantForTest(true, false, { scanned: true })
    expect(swarmHeld()).toBe(true)
    markSwarmHeld()
    setSwarmGrantForTest(false, false, { scanned: true, held: localStorage.getItem(HELD_KEY) === '1' })
    expect(swarmHeld()).toBe(true)
    expect(liveShareDeps().live()).toBe(false)
    // The LIVE switch still switches: only publishing is held.
    expect(useCyberspace.getState().live).toBe(true)
  })

  it('an earlier build\'s strike left on the device (a destroyed cell kept, untagged) holds the device', async () => {
    const db = await openTerrainDb()
    // An older preview build wrote a bare list, its grant's strikes included.
    await putMany(db, META, [{ key: destroyedKey('f'.repeat(64), '1,2,3'), value: [7] }])
    db.close()
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(true)
    expect(localStorage.getItem(HELD_KEY)).toBe('1')
    expect(liveShareDeps().live()).toBe(false)
  })

  it('a real strike\'s destroyed cells (this build tags them real) are no leftover: nothing held', async () => {
    const db = await openTerrainDb()
    // Only this build's rows on the device: the older build's from the test before taken away.
    await request(db.transaction(META, 'readwrite').objectStore(META).delete(destroyedKey('f'.repeat(64), '1,2,3')))
    await writeDestroyed(db, 'e'.repeat(64), '4,5,6', [9, 10])
    expect(await readDestroyed(db, 'e'.repeat(64), '4,5,6')).toEqual([9, 10])
    db.close()
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(false)
    expect(localStorage.getItem(HELD_KEY)).toBe(null)
    expect(liveShareDeps().live()).toBe(true)
  })

  it('a strike under the grant (its rows tagged grant) holds the device, localStorage cleared or not (review of 475faa81)', async () => {
    const db = await openTerrainDb()
    const owner = 'd'.repeat(64)
    await writeDestroyed(db, owner, '7,8,9', [3], true)
    expect(await readDestroyedRow(db, owner, '7,8,9')).toEqual({ cells: [3], grant: true })
    db.close()
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(true)
    expect(liveShareDeps().live()).toBe(false)
    const db2 = await openTerrainDb()
    await request(db2.transaction(META, 'readwrite').objectStore(META).delete(destroyedKey(owner, '7,8,9')))
    db2.close()
  })

  it('the grant\'s aiming wall kept on the device holds it too, even emptied', async () => {
    const db = await openTerrainDb()
    const owner = 'c'.repeat(64)
    await writeSwarmWall(db, owner, {})
    db.close()
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(true)
    const db2 = await openTerrainDb()
    await request(db2.transaction(META, 'readwrite').objectStore(META).delete(swarmWallKey(owner)))
    db2.close()
  })

  it('production is never held, whatever is kept', async () => {
    host.preview = false
    markSwarmHeld()
    setSwarmGrantForTest(true, false, { held: true, scanned: false })
    expect(swarmHeld()).toBe(false)
    expect(liveShareDeps().live()).toBe(true)
  })
})
