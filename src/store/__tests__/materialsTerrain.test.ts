/**
 * materialsTerrain.test.ts - a material through TERRAIN's real code: the preview's ingredients, a prize taken into the
 * bag, placed, mined back, what the stats say of it, and that a preview holding one publishes nothing while the live
 * site places none.
 */

import 'fake-indexeddb/auto'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { MATERIALS_NOT_YET, setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { useBlueprints } from '../useBlueprints'
import { collectedFor } from '../inventorySync'
import { miningRecordFor, setMiningDeps } from '../miningStats'
import { totalsOf } from '../../lib/miningRecord'
import { takeToy } from '../../lib/blueprint/smashRun'
import { setSwarmGrantForTest, swarmHeld } from '../../lib/swarm/swarmGrant'
import { KIT } from '../../lib/materials/materialGrant'
import { setMaterialsSwitchForTest } from '../../lib/materials/released'
import { HULLPLATE } from '../../lib/materials/materialRecipes'
import { anyDestroyedKept } from '../../lib/terrain/terrainDb'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const at = (hostname: string): void => { vi.stubGlobal('location', { hostname, search: '' }) }
let me = '', n = 0

beforeEach(async () => {
  at('localhost')
  if (T().active) await T().exit()
  setTerrainSession(null)
  setSwarmGrantForTest(false)
  setMaterialsSwitchForTest(false)
  me = (++n).toString(16).padStart(64, 'd')
  setMiningDeps({ self: () => me })
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: me, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
})
afterEach(() => { vi.unstubAllGlobals() })

async function open(): Promise<[number, number, number]> {
  await T().enter()
  await T().survey(chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0)))
  const w = terrainSession!.world
  for (let y = 30; y > 0; y--) for (let x = 2; x < 30; x++) if (!w.blockCs(x, y, 4)) return [x, y, 4]
  throw new Error('no open cell')
}
const take = (): boolean => {
  useBlueprints.getState().addToys([{ rowKey: 'toy', owner: me, prize: { type: 'block', block: HULLPLATE, count: 8 }, name: 'Hullplate', maker: 'game', lookup: '', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 1 }])
  return takeToy('toy')
}

describe('a material in TERRAIN', () => {
  it('is taken, placed and mined back, and is no block mined', async () => {
    const cell = await open()
    expect(swarmHeld()).toBe(false)
    setMaterialsSwitchForTest(true)
    expect(take()).toBe(true)
    expect(T().message).toMatch(/^\+8 Hullplate: slot \d\.$/)
    expect(T().inventory.counts[HULLPLATE]).toBe(8)
    T().selectSlot(T().inventory.hotbar.indexOf(HULLPLATE))
    expect(T().place(null, { cell, eye: null })).toBe(true)
    expect(T().inventory.counts[HULLPLATE]).toBe(7)
    expect(terrainSession!.world.blockCs(...cell)).toBe(HULLPLATE)
    expect(T().mine({ cell, normal: [0, 1, 0], distance: 1 })).toBe(true)
    expect(T().inventory.counts[HULLPLATE]).toBe(8)
    const rec = miningRecordFor(me)
    expect([totalsOf(rec).c.placed, totalsOf(rec).c.mined ?? 0, totalsOf(rec).k[HULLPLATE]]).toEqual([1, 0, undefined])
    expect(rec.first.made64).toBeGreaterThan(0)
    expect(collectedFor(me)[HULLPLATE]).toBeGreaterThanOrEqual(8)
  })

  it('keeps the preview to itself from the moment it is held, with the browser\'s small storage cleared too', async () => {
    await open()
    take()
    expect(swarmHeld()).toBe(true)
    await new Promise((r) => setTimeout(r, 20))
    expect(await anyDestroyedKept()).toBe(true)
  })

  it('is not placed on a preview opened without ?materials=1', async () => {
    const cell = await open()
    take()
    T().selectSlot(T().inventory.hotbar.indexOf(HULLPLATE))
    expect(T().place(null, { cell, eye: null })).toBe(false)
    expect(T().message).toBe(MATERIALS_NOT_YET)
    expect(T().inventory.counts[HULLPLATE]).toBe(8)
  })

  it('is not placed on the live site', async () => {
    const cell = await open()
    take()
    setMaterialsSwitchForTest(true)
    T().selectSlot(T().inventory.hotbar.indexOf(HULLPLATE))
    at('www.onosendai.tech')
    expect(T().place(null, { cell, eye: null })).toBe(false)
    expect(T().message).toBe(MATERIALS_NOT_YET)
    expect(T().inventory.counts[HULLPLATE]).toBe(8)
    expect(terrainSession!.world.blockCs(...cell)).toBe(0)
  })
})

describe('the preview\'s ingredients', () => {
  it('top the bag up on load, count as obtained, hold the device, and are never given on the live site', async () => {
    setMaterialsSwitchForTest(true)
    await T().enter()
    for (const [id, count] of KIT) expect(T().inventory.counts[id]).toBe(count)
    expect(T().inventory.hotbar).toEqual(expect.arrayContaining([1, 40, 2]))
    expect(collectedFor(me)[40]).toBe(128)
    expect(swarmHeld()).toBe(true)
    await T().exit()
    setTerrainSession(null)
    at('www.onosendai.tech')
    me = (++n).toString(16).padStart(64, 'd')
    useCyberspace.setState({ identity: { pubkey: me, npub: '' } })
    await T().enter()
    expect(T().inventory.counts[40]).toBeUndefined()
  })
})
