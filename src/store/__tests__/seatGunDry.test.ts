/**
 * seatGunDry.test.ts - the gatling's rounds running out while FIRE is held (owner, 2026-12-29, round 11, set A): with
 * no round and no can, the dry spin (gunDry) and no round leaves; a can in the bag opens by itself and the fire loop is
 * cut for GUN_RELOAD_S (gunReload), the can's load heard in the break at the gun's level, no round leaving until it is
 * over. The sounds and the field are stand-ins: nothing plays, nothing is written or sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const sound = vi.hoisted(() => ({ dry: [] as boolean[], reloads: 0, loaded: [] as unknown[] }))
vi.mock('../../lib/ships/sound/gatlingSound', async (orig) => ({
  ...(await orig<typeof import('../../lib/ships/sound/gatlingSound')>()),
  gunHold: vi.fn(), gunRound: vi.fn(), gunHit: vi.fn(() => false), blockBreak: vi.fn(), preloadGunSounds: vi.fn(),
  gunDry: vi.fn((on: boolean) => { sound.dry.push(on) }),
  gunReload: vi.fn(() => { sound.reloads++; return true }),
}))
vi.mock('../../lib/ships/sound/ammoCanSound', async (orig) => ({
  ...(await orig<typeof import('../../lib/ships/sound/ammoCanSound')>()),
  canLoaded: vi.fn((o?: unknown) => { sound.loaded.push(o ?? null) }),
}))
// Nothing in the way of a round: it flies its full range and strikes nothing.
vi.mock('../../lib/terrain/raycast', async (orig) => ({ ...(await orig<typeof import('../../lib/terrain/raycast')>()), raycast: () => null }))
vi.mock('../../lib/ships/workPad', async (orig) => ({ ...(await orig<typeof import('../../lib/ships/workPad')>()), withPadBlocks: () => () => 0 }))
const field = vi.hoisted(() => ({ s: { world: { origin: { x: 0n, y: 0n, z: 0n } }, plane: 0 } as unknown }))
vi.mock('../useTerrain', async (orig) => {
  const real = await orig<typeof import('../useTerrain')>()
  return { ...real, get terrainSession() { return field.s } }
})

import { GUN_LEVEL, GUN_RELOAD_S, RELOAD_LOAD_AT_S } from '../../lib/ships/sound/gatlingSound'
import { gunState, gunTick, resetSeatGunForTest } from '../seatGun'
import { seatGun } from '../../lib/ships/seatWeapon'
import { useTerrain } from '../useTerrain'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { GATLING_RATE } from '../../lib/ships/gatling'

const bag = (rounds: number, ammoCans: number): void => { useTerrain.setState({ inventory: { ...emptyInventory(), rounds, ammoCans } as Inventory }) }
const inv = (): Inventory => useTerrain.getState().inventory
/** FIRE held, the barrels up to speed, the tick at `t0`. */
function held(t0: number): void {
  seatGun.held = true; seatGun.speed = 1; seatGun.at = t0
  gunTick(t0)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
  resetSeatGunForTest()
  sound.dry = []; sound.reloads = 0; sound.loaded = []
  terrainCursor.eye = [0, 0, 0]
  terrainCursor.look = [0, 0, -1]
})
afterEach(() => {
  seatGun.held = false; seatGun.speed = 0; seatGun.at = 0
  resetSeatGunForTest()
  terrainCursor.eye = null
  terrainCursor.look = null
  vi.useRealTimers()
})

describe('the rounds run out while FIRE is held', () => {
  it('no round and no can: the dry spin once, nothing spent; rounds again, the fire loop', () => {
    bag(3, 0)
    held(1000)
    // A second's worth: the 3 fire, then nothing is left.
    gunTick(2000)
    expect(inv().rounds ?? 0).toBe(0)
    expect(sound.dry).toEqual([])
    gunTick(2100)
    expect(sound.dry).toEqual([true])
    expect(gunState(2100).dry).toBe(true)
    gunTick(2200)
    expect(sound.dry).toEqual([true])
    // A can made while still held: it opens, and the gun fires again.
    bag(0, 1)
    gunTick(2300)
    expect(sound.reloads).toBe(1)
  })

  it('a can in the bag: it opens by itself, the fire loop cut for GUN_RELOAD_S, its load in the break at the gun\'s level; no round leaves in it', () => {
    bag(2, 1)
    held(1000)
    gunTick(1000 + 1000 / GATLING_RATE * 4)
    // The can opened as the rounds ran out.
    expect(sound.reloads).toBe(1)
    expect(sound.loaded).toEqual([{ delay: RELOAD_LOAD_AT_S, level: GUN_LEVEL }])
    const t = 1000 + 1000 / GATLING_RATE * 4
    expect(gunState(t).reloading).toBe(true)
    const rounds = inv().rounds ?? 0
    gunTick(t + GUN_RELOAD_S * 1000 - 50)
    expect(inv().rounds ?? 0).toBe(rounds)
    expect(gunState(t + GUN_RELOAD_S * 1000).reloading).toBe(false)
    gunTick(t + GUN_RELOAD_S * 1000 + 100)
    expect(inv().rounds ?? 0).toBeLessThan(rounds)
    expect(sound.dry).toEqual([])
  })
})
