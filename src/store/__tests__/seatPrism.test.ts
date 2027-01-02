/**
 * seatPrism.test.ts - TRIARCH's dual PRISM laser firing (store/seatPrism.ts): a tap is one pulse of the wide fan at 1.0
 * a ray; held, the rays close and their damage rises to 3.0 a ray at three seconds, 30 into one block; let go, it is the
 * wide fan again. What it does to a block is the chain gun's rule: the same count (roundsFor), the same write (loose,
 * whole), and the same blocks take nothing (someone else's, past the gate). The sounds and the field are stand-ins:
 * nothing plays, nothing is written or sent.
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

vi.mock('../../lib/ships/sound/prismSound', () => ({ prismHold: vi.fn(), prismPulseSound: vi.fn() }))
vi.mock('../../lib/ships/sound/gatlingSound', async (orig) => ({ ...(await orig<typeof import('../../lib/ships/sound/gatlingSound')>()), blockBreak: vi.fn(), preloadGunSounds: vi.fn(), gunHold: vi.fn() }))
// TRIARCH is a kind of ship here, as on a preview with its switch on (lib/ships/triarch/flag.ts).
vi.mock('../../lib/ships/triarch/flag', () => ({ TRIARCH_ON: true }))
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))
vi.mock('../../lib/ships/workPad', async (orig) => ({ ...(await orig<typeof import('../../lib/ships/workPad')>()), withPadBlocks: () => () => 0, padBlockAt: () => 0 }))
// A wall square to the aim, 30 cells ahead: a ray strikes the cell it meets there.
const world = vi.hoisted(() => ({ wall: true, resists: false, gate: null as string | null, struck: [] as Array<Array<{ at: number[]; loose: boolean }>>, need: 3 }))
vi.mock('../../lib/terrain/raycast', async (orig) => ({
  ...(await orig<typeof import('../../lib/terrain/raycast')>()),
  raycast: (o: readonly number[], d: readonly number[], max: number) => {
    if (!world.wall || !(d[2] < 0)) return null
    const t = (-30 - o[2]) / d[2]
    if (t < 0 || t > max) return null
    return { cell: [Math.round(o[0] + d[0] * t), Math.round(o[1] + d[1] * t), -30], normal: [0, 0, 1], distance: t }
  },
}))
vi.mock('../../lib/ships/gatling', async (orig) => ({ ...(await orig<typeof import('../../lib/ships/gatling')>()), roundsFor: () => world.need }))
const field = vi.hoisted(() => ({ s: { world: { origin: { x: 0n, y: 0n, z: 0n }, blockCs: () => 1 }, plane: 0 } as unknown }))
vi.mock('../useTerrain', async (orig) => {
  const real = await orig<typeof import('../useTerrain')>()
  return { ...real, get terrainSession() { return field.s }, strikeGate: () => () => world.gate, strikeResists: () => world.resists }
})
vi.mock('../useSwarm', async (orig) => ({ ...(await orig<typeof import('../useSwarm')>()), strikeCells: (_s: unknown, cells: Array<{ at: number[]; loose: boolean }>) => { world.struck.push(cells) } }))
vi.mock('../walkAhead', async (orig) => ({ ...(await orig<typeof import('../walkAhead')>()), eventsAhead: () => 0 }))

import { holdPrism, prismTick, releasePrism, resetSeatPrismForTest, usePrism } from '../seatPrism'
import { PRISM_RATE, prismFx, resetPrismFxForTest } from '../../lib/ships/triarch/prism'
import { useShip } from '../useShip'
import { useTerrain } from '../useTerrain'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { BRAWLER, TRIARCH } from '../../lib/ships/shipDef'
import { emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'

const loosened = (): number[][] => world.struck.flat().map((c) => c.at.map((v) => v + 0))
const spreadX = (): number => Math.max(...prismFx.rays.map((r) => r.to[0])) - Math.min(...prismFx.rays.map((r) => r.to[0]))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
  resetSeatPrismForTest(); resetPrismFxForTest()
  world.wall = true; world.resists = false; world.gate = null; world.struck = []; world.need = 3
  // The ship in your hand, a preview's own: a change of what you hold looks at the seat (store/useShip.ts), and you stay in it.
  useShip.setState({ seated: null })
  useTerrain.setState({ active: true, inventory: { ...emptyInventory(), hotbar: [TRIARCH.itemId], slot: 0, ships: { triarch: 'granted' }, rounds: 77 } as Inventory })
  useShip.setState({ seated: TRIARCH })
  terrainCursor.eye = [0, 0, 0]
  terrainCursor.look = [0, 0, -1]
})
afterEach(() => {
  releasePrism(); resetSeatPrismForTest(); resetPrismFxForTest()
  useShip.setState({ seated: null })
  terrainCursor.eye = null; terrainCursor.look = null
  vi.useRealTimers()
})

describe('a tap of LASER', () => {
  it('is one pulse of the wide fan: ten rays far apart, each its own colour, 1.0 a ray', () => {
    world.need = 1
    holdPrism(1000)
    expect(prismFx.held).toBe(true)
    expect(prismFx.pulsedAt).toBe(1000)
    expect(prismFx.rays.every((r) => r.hit)).toBe(true)
    // Wide: the fans' ends span tens of cells along the wall.
    expect(spreadX()).toBeGreaterThan(20)
    // Each its own colour, mirrored: the two outermost are the same red, none is white.
    const c = prismFx.rays.map((r) => r.colour.map((v) => Math.round(v * 255)).join(','))
    expect(new Set(c).size).toBe(5)
    expect(c[4]).toBe('255,43,43')
    expect(c[5]).toBe('255,43,43')
    releasePrism(1040)
    expect([prismFx.held, prismFx.t, usePrism.getState().since]).toEqual([false, 0, null])
    // Blocks needing one came loose, a strip of them, each whole: written once let go.
    const cells = loosened()
    expect(cells.length).toBeGreaterThanOrEqual(8)
    expect(world.struck.flat().every((x) => x.loose)).toBe(true)
    expect(new Set(cells.map((x) => x.join())).size).toBe(cells.length)
  })

  it('at 1.0 a ray leaves a block that needs 3 standing', () => {
    holdPrism(1000)
    releasePrism(1040)
    expect(loosened()).toEqual([])
  })

  it('spends no rounds: the cores never run out', () => {
    holdPrism(1000)
    prismTick(2000)
    releasePrism(2001)
    expect(useTerrain.getState().inventory.rounds).toBe(77)
  })
})

describe('LASER held', () => {
  it('closes on one point over three seconds, whitening, and its damage rises to 3.0 a ray', () => {
    world.wall = false
    holdPrism(1000)
    const wide = spreadX()
    const seen: Array<{ t: number; spread: number; green: number }> = []
    for (const ms of [1000, 2000, 3000, 3500]) { prismTick(1000 + ms); seen.push({ t: prismFx.t, spread: spreadX(), green: prismFx.rays[4].colour[1] }) }
    expect(seen[0].spread).toBeLessThan(wide)
    expect(seen[1].spread).toBeLessThan(seen[0].spread)
    expect(seen[2].spread).toBeLessThan(seen[1].spread)
    expect(seen.map((s) => Math.round(s.t * 10) / 10)).toEqual([1, 2, 3, 3.5])
    // The red ray's green rises to white.
    expect(seen[0].green).toBeGreaterThan(0x2b / 255)
    expect(seen[2].green).toBe(1)
    expect(prismFx.rays.every((r) => r.colour.every((v) => v === 1))).toBe(true)
  })

  it('at full focus the ten rays are one: 30 into one block a pulse, and a block needing 30 comes loose on it', () => {
    world.need = 30
    holdPrism(1000)
    // Three seconds on, nothing of 30 has come loose from the spread rays.
    prismTick(3990)
    expect(loosened()).toEqual([])
    prismTick(4000 + 1)
    // Every ray on the one cell the aim is on.
    const cells = new Set(prismFx.rays.map((r) => `${Math.round(r.to[0] - 0.5)},${Math.round(r.to[1] - 0.5)}`))
    expect(cells.size).toBe(1)
    // The next pulse at full focus: ten rays at 3.0 into it.
    prismTick(4000 + 1000 / PRISM_RATE + 2)
    releasePrism(4400)
    expect(loosened()).toEqual([[0, 0, -30]])
  })

  it('let go, it is the wide fan again: the next tap starts from nothing', () => {
    holdPrism(1000)
    prismTick(4100)
    expect(prismFx.t).toBeGreaterThan(3)
    releasePrism(4200)
    expect(prismFx.t).toBe(0)
    world.struck = []
    holdPrism(5000)
    expect(prismFx.t).toBe(0)
    expect(spreadX()).toBeGreaterThan(20)
    releasePrism(5040)
    // What the long hold had counted toward a block is forgotten with it.
    expect(loosened()).toEqual([])
  })
})

describe('what the LASER may not loosen is what the chain gun may not', () => {
  it('a block someone else placed takes nothing', () => {
    world.need = 1; world.resists = true
    holdPrism(1000); prismTick(2000); releasePrism(2001)
    expect(loosened()).toEqual([])
  })

  it('a block past the ring you publish from, or in a chunk you cannot build in, takes nothing', () => {
    world.need = 1; world.gate = 'range'
    holdPrism(1000); prismTick(2000); releasePrism(2001)
    expect(loosened()).toEqual([])
    world.gate = 'locked'
    holdPrism(3000); prismTick(4000); releasePrism(4001)
    expect(loosened()).toEqual([])
  })

  it('only a seat with the LASER fires it', () => {
    useTerrain.setState({ active: true, inventory: { ...emptyInventory(), hotbar: [BRAWLER.itemId], slot: 0, ships: { brawler: 'granted' } } as Inventory })
    useShip.setState({ seated: BRAWLER })
    holdPrism(1000)
    expect([prismFx.held, usePrism.getState().since]).toEqual([false, null])
  })
})
