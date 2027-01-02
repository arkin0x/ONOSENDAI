/**
 * chainGunShared.test.ts - one chain gun, two ships (owner, 2027-01-02: "make sure you reuse the chain gun code from
 * the brawler"): TRIARCH's CHAIN GUN is the Brawler's gatling, the very same firing (store/seatGun.ts), and the
 * Brawler's is exactly what it was.
 *
 * - The Brawler's rounds leave from where they always did: 2.6 ahead of the eye and 1.35 under it, to the number.
 * - TRIARCH's leave from its keel housing under the chin; nothing else differs.
 * - The same round at the same block does the same thing from either seat: it takes roundsFor rounds, then the block
 *   comes loose whole through the same write (useSwarm.ts strikeCells, loose), one round spent each, and a block
 *   someone else placed, or one past the gate, takes nothing.
 * - A block's count is whole rounds unless a count is given (the PRISM's): the tally is the Brawler's as it was.
 * The sounds and the field are stand-ins: nothing plays, nothing is written or sent.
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

vi.mock('../../lib/ships/sound/gatlingSound', async (orig) => ({
  ...(await orig<typeof import('../../lib/ships/sound/gatlingSound')>()),
  gunHold: vi.fn(), gunRound: vi.fn(), gunHit: vi.fn(() => false), blockBreak: vi.fn(), preloadGunSounds: vi.fn(), gunDry: vi.fn(), gunReload: vi.fn(() => true),
}))
vi.mock('../../lib/ships/sound/ammoCanSound', async (orig) => ({ ...(await orig<typeof import('../../lib/ships/sound/ammoCanSound')>()), canLoaded: vi.fn() }))
// TRIARCH is a kind of ship here, as on a preview with its switch on (lib/ships/triarch/flag.ts).
vi.mock('../../lib/ships/triarch/flag', () => ({ TRIARCH_ON: true }))
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))
vi.mock('../../lib/ships/workPad', async (orig) => ({ ...(await orig<typeof import('../../lib/ships/workPad')>()), withPadBlocks: () => () => 0, padBlockAt: () => 0 }))
// One block straight ahead, 20 cells off: every round strikes it.
const world = vi.hoisted(() => ({ hit: { cell: [0, 0, -20] as [number, number, number], normal: [0, 0, 1] as [number, number, number], distance: 19.5 } as unknown, resists: false, gate: null as string | null, struck: [] as unknown[] }))
vi.mock('../../lib/terrain/raycast', async (orig) => ({ ...(await orig<typeof import('../../lib/terrain/raycast')>()), raycast: () => world.hit }))
const field = vi.hoisted(() => ({ s: { world: { origin: { x: 0n, y: 0n, z: 0n }, blockCs: () => 1 }, plane: 0 } as unknown }))
vi.mock('../useTerrain', async (orig) => {
  const real = await orig<typeof import('../useTerrain')>()
  return { ...real, get terrainSession() { return field.s }, strikeGate: () => () => world.gate, strikeResists: () => world.resists }
})
vi.mock('../useSwarm', async (orig) => ({ ...(await orig<typeof import('../useSwarm')>()), strikeCells: (_s: unknown, cells: unknown) => { world.struck.push(cells) } }))
vi.mock('../walkAhead', async (orig) => ({ ...(await orig<typeof import('../walkAhead')>()), eventsAhead: () => 0 }))

import { gunTick, resetSeatGunForTest } from '../seatGun'
import { gunFx, resetGunFxForTest, seatGun } from '../../lib/ships/seatWeapon'
import { useTerrain } from '../useTerrain'
import { useShip } from '../useShip'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { emptyInventory, roundsHeld, type Inventory } from '../../lib/terrain/terrainDb'
import { GATLING_MUZZLE, GATLING_RANGE, GATLING_RATE, HitTally, muzzleOf, roundsFor } from '../../lib/ships/gatling'
import { BRAWLER, TRIARCH, type ShipKind } from '../../lib/ships/shipDef'
import { kAt } from '../../lib/terrain/generate'

const inv = (): Inventory => useTerrain.getState().inventory
/** FIRE held from the seat of `kind`, the barrels up to speed; then `rounds` rounds' worth of time. What was fired. */
function fire(kind: ShipKind, rounds: number): { from: number[][]; spent: number; struck: unknown[] } {
  // The ship in your hand, a preview's own, with its rounds: spending one looks at the seat (store/useShip.ts), and you stay in it.
  const held = { ...emptyInventory(), hotbar: [kind.itemId], slot: 0, ships: { [kind.id]: 'granted' }, rounds: 500 } as Inventory
  useShip.setState({ seated: null })
  useTerrain.setState({ active: true, inventory: held })
  useShip.setState({ seated: kind })
  // And again in the seat: the field coming up reads what you hold afresh.
  useTerrain.setState({ inventory: held })
  world.struck = []
  seatGun.held = true; seatGun.speed = 1; seatGun.at = 1000
  gunTick(1000)
  for (let i = 1; i <= rounds; i++) gunTick(1000 + (i * 1000) / GATLING_RATE + 0.001 * i)
  seatGun.held = false
  // Past the batch's wait: what came loose is written.
  gunTick(1000 + (rounds * 1000) / GATLING_RATE + 5000)
  const from = gunFx.tracers.filter((t) => Number.isFinite(t.at)).map((t) => [...t.from])
  return { from, spent: 500 - roundsHeld(inv()), struck: world.struck }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
  resetSeatGunForTest(); resetGunFxForTest()
  world.resists = false; world.gate = null; world.struck = []
  terrainCursor.eye = [0, 0, 0]
  terrainCursor.look = [0, 0, -1]
})
afterEach(() => {
  seatGun.held = false; seatGun.speed = 0; seatGun.at = 0
  resetSeatGunForTest(); resetGunFxForTest()
  useShip.setState({ seated: null })
  terrainCursor.eye = null; terrainCursor.look = null
  vi.useRealTimers()
})

describe('the Brawler\'s gatling is what it was', () => {
  it('its muzzle is 2.6 ahead of the eye and 1.35 under it, and a kind that names none has the same', () => {
    expect(GATLING_MUZZLE).toEqual({ ahead: 2.6, down: 1.35, right: 0 })
    expect(BRAWLER.gunMuzzle).toBeUndefined()
    expect(muzzleOf(BRAWLER)).toBe(GATLING_MUZZLE)
    expect(muzzleOf(null)).toBe(GATLING_MUZZLE)
    expect([GATLING_RANGE, GATLING_RATE]).toEqual([64, 20])
  })

  it('every round leaves from there, to the number', () => {
    const { from } = fire(BRAWLER, 6)
    expect(from.length).toBe(6)
    // The eye's cell centre (0.5), 2.6 ahead down -Z, 1.35 under: exactly what the Brawler's own numbers gave.
    for (const f of from) expect(f).toEqual([0.5, 0.5 - 1.35, 0.5 - 2.6])
  })

  it('a block counts whole rounds and comes loose on the last, as it always did', () => {
    const t = new HitTally()
    expect([t.hit('a', 3), t.hit('a', 3), t.share('a'), t.hit('a', 3), t.share('a')]).toEqual([false, false, 2 / 3, true, 0])
    expect(new HitTally().hit('b', 1)).toBe(true)
  })
})

describe('TRIARCH\'s CHAIN GUN is the same gun', () => {
  it('its rounds leave from the keel housing under its chin, and nothing else differs', () => {
    expect(muzzleOf(TRIARCH)).toEqual({ ahead: 0.97, down: 2.51, right: 0.56 })
    const { from } = fire(TRIARCH, 6)
    expect(from.length).toBe(6)
    for (const f of from) { expect(f[0]).toBeCloseTo(0.5 + 0.56, 9); expect(f[1]).toBeCloseTo(0.5 - 2.51, 9); expect(f[2]).toBeCloseTo(0.5 - 0.97, 9) }
    expect(TRIARCH.weapon).toContain('fire')
    expect(TRIARCH.rounds).toBe(BRAWLER.rounds)
  })

  it('the same rounds at the same block do the same from either seat: the block comes loose whole, by the same write', () => {
    const need = roundsFor(1, kAt(0n, 0n, -20n, 0))
    expect(need).toBeGreaterThanOrEqual(1)
    const a = fire(BRAWLER, need)
    resetSeatGunForTest(); resetGunFxForTest()
    const b = fire(TRIARCH, need)
    expect(a.spent).toBe(need)
    expect(b.spent).toBe(a.spent)
    expect(useShip.getState().seated).toBe(TRIARCH)
    expect(a.struck).toEqual([[{ at: [0, 0, -20], loose: true }]])
    expect(b.struck).toEqual(a.struck)
  })

  it('someone else\'s block, and one past the gate, take nothing from either seat', () => {
    for (const kind of [BRAWLER, TRIARCH]) {
      world.resists = true
      expect(fire(kind, 12).struck).toEqual([])
      resetSeatGunForTest(); resetGunFxForTest()
      world.resists = false; world.gate = 'locked'
      expect(fire(kind, 12).struck).toEqual([])
      resetSeatGunForTest(); resetGunFxForTest()
      world.gate = null
    }
  })
})
