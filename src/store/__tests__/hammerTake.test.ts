/**
 * hammerTake.test.ts: taking placed blocks and finding the Hammer, at TERRAIN's real code paths (store/useTerrain.ts
 * mine; store/hammerFind.ts; owner, 2026-12-26). A placed block is stuck without the Hammer or the Compiler in hand: it
 * wiggles, the line names the tool, nothing is taken. With one in hand a quick hit begins, its clang sounds at the
 * blow and the block is taken then, into the bag, as a take does. Natural ground is taken as always. The third take
 * makes the Hammer fall out. IndexedDB is fake-indexeddb; the relay is mocked.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
// A preview's ?hammer=again, switched by each test (lib/blueprint/devGrant.ts; its host gate is hammerAgainProduction.test.ts).
const again = vi.hoisted(() => ({ on: false }))
vi.mock('../../lib/blueprint/devGrant', async (orig) => {
  const mod = await orig<typeof import('../../lib/blueprint/devGrant')>()
  return { ...mod, hammerAgain: () => again.on }
})
vi.mock('../../lib/blueprint/smashSound', async (orig) => {
  const mod = await orig<typeof import('../../lib/blueprint/smashSound')>()
  return { ...mod, pickupSound: vi.fn() }
})
vi.mock('../../lib/sfxFiles', async (orig) => {
  const mod = await orig<typeof import('../../lib/sfxFiles')>()
  return { ...mod, preloadSfxFiles: () => {} }
})

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { fieldLoaded, pickUpHand, setTerrainSession, terrainSession, useTerrain, type TerrainSession } from '../useTerrain'
import { useLooseFx, resetLooseFx } from '../useLooseFx'
import { useQuarry } from '../useQuarry'
import { pickupSound } from '../../lib/blueprint/smashSound'
import { dueOnVisit, dropHammer, forgetStaleDrop, resetHammerDrop, useHammerDrop, collectHammer } from '../hammerFind'
import { sfx } from '../../lib/sfx'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY } from '../../lib/terrain/blocks'
import { HAMMER_ID, emptyInventory, withCompiler, withHammer, type Inventory } from '../../lib/terrain/terrainDb'
import { HIT_IMPACT_MS } from '../../lib/blueprint/hammerAnim'
import { useToolHit, resetToolHit } from '../../terrain/toolHit'
import { kvSet } from '../../lib/kvStore'
import { takesKey } from '../../lib/hammer/hammerRules'
import type { RayHit } from '../../lib/terrain/raycast'

let identityNo = 0
let A = ''
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const hitAt = (c: readonly [number, number, number]): RayHit => ({ cell: [c[0], c[1], c[2]], normal: [0, 1, 0], distance: 1 })

/** Natural cells with ground under them, away from where you stand. */
function naturalCells(n: number): Array<[number, number, number]> {
  const s = terrainSession!
  const out: Array<[number, number, number]> = []
  for (let y = 1; y < 32 && out.length < n; y++) for (let z = 0; z < 32 && out.length < n; z++) for (let x = 0; x < 32 && out.length < n; x++) {
    if (x === 16 && z === 16) continue
    if (s.world.blockCs(x, y, z) !== EMPTY && s.world.naturalCs(x, y, z) && s.world.blockCs(x, y + 1, z) === EMPTY) out.push([x, y, z])
  }
  return out
}

async function openSurveyed(): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  // The saved inventory read: until then the bag is not the field's.
  for (let i = 0; i < 200 && !fieldLoaded(terrainSession); i++) await new Promise((r) => setTimeout(r, 5))
  expect(fieldLoaded(terrainSession)).toBe(true)
}

/** A block placed on top of natural ground: returns its cell. */
function placeOne(): [number, number, number] {
  const [x, y, z] = naturalCells(1)[0]
  const id = 2
  T().carry(id, 5)
  useTerrain.setState({ inventory: { ...T().inventory, slot: T().inventory.hotbar.indexOf(id) } })
  expect(T().place(hitAt([x, y, z]), undefined)).toBe(true)
  expect(T().inventory.counts[id]).toBe(4)
  expect(terrainSession!.world.naturalCs(x, y + 1, z)).toBe(false)
  expect(terrainSession!.world.blockCs(x, y + 1, z)).toBe(id)
  return [x, y + 1, z]
}

const hold = (inv: Inventory, id: number): Inventory => ({ ...inv, slot: inv.hotbar.indexOf(id) })

let play: MockInstance<typeof sfx.play>

beforeEach(async () => {
  vi.useRealTimers()
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  identityNo++
  A = identityNo.toString(16).padStart(64, 'a')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
  resetLooseFx(); resetHammerDrop(); resetToolHit()
  play = vi.spyOn(sfx, 'play')
})
afterEach(() => {
  play.mockRestore()
  vi.useRealTimers()
})

describe('a placed block', () => {
  it('without the Hammer or the Compiler in hand is stuck: it wiggles, the line names the tool, nothing is taken', async () => {
    await openSurveyed()
    const c = placeOne()
    useTerrain.setState({ inventory: { ...T().inventory, slot: 7 } })
    expect(T().mine(hitAt(c))).toBe(false)
    expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(2)
    expect(T().message).toBe('Use Hammer to loosen a placed block')
    expect(useLooseFx.getState().shows.map((s) => s.kind)).toEqual(['stuck'])
  })

  it('with the Compiler yours, the line names the Compiler', async () => {
    await openSurveyed()
    const c = placeOne()
    useTerrain.setState({ inventory: { ...withCompiler(T().inventory), slot: 7 } })
    expect(T().mine(hitAt(c))).toBe(false)
    expect(T().message).toBe('Use Compiler to loosen a placed block')
  })

  it('with the Hammer in hand: a quick hit, and at the blow the clang and the block gone, floating where it was as a Quarry Charge drop', async () => {
    await openSurveyed()
    const c = placeOne()
    const before = T().inventory.counts[2] ?? 0
    useTerrain.setState({ inventory: hold(withHammer(T().inventory), HAMMER_ID) })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(T().mine(hitAt(c))).toBe(true)
    expect(useToolHit.getState().clock.at).not.toBeNull()
    // Until the blow: the block in its cell, nothing carried, nothing heard.
    expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(2)
    expect(T().inventory.counts[2]).toBe(before)
    expect(play.mock.calls.map((x) => x[0])).not.toContain('hammerClang')
    vi.advanceTimersByTime(HIT_IMPACT_MS)
    expect(play.mock.calls.map((x) => x[0])).toContain('hammerClang')
    // Gone from its cell, floating there as the charge's drops float (store/useQuarry.ts), not in the bag yet, and no
    // take's sound or delete-style show of its own.
    expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(EMPTY)
    const o = terrainSession!.world.origin
    const key = `${o.x + BigInt(c[0])},${o.y + BigInt(c[1])},${o.z + BigInt(c[2])},0`
    const drop = useQuarry.getState().drops.find((d) => d.key === key)!
    expect(drop).toBeTruthy()
    expect(drop.id).toBe(2)
    expect(T().inventory.counts[2]).toBe(before)
    expect(play.mock.calls.map((x) => x[0])).not.toContain('mine')
    expect(useLooseFx.getState().shows.filter((s) => s.kind === 'loose')).toEqual([])
    // Picked up as a charge's drop is: carried, with the pickup's sound.
    vi.useRealTimers()
    expect(useQuarry.getState().collectDrops([drop])).toBe(1)
    for (let i = 0; i < 200 && (T().inventory.counts[2] ?? 0) === before; i++) await new Promise((r) => setTimeout(r, 5))
    expect(T().inventory.counts[2]).toBe(before + 1)
    expect(pickupSound).toHaveBeenCalled()
  })

  it('with the Compiler in hand: its deeper clang', async () => {
    await openSurveyed()
    const c = placeOne()
    const inv = withCompiler(T().inventory)
    useTerrain.setState({ inventory: hold(inv, inv.hotbar.find((h) => h === 1000)!) })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(T().mine(hitAt(c))).toBe(true)
    vi.advanceTimersByTime(HIT_IMPACT_MS)
    expect(play.mock.calls.map((x) => x[0])).toContain('compilerClang')
    expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(EMPTY)
    expect(useQuarry.getState().drops.some((d) => d.id === 2)).toBe(true)
  })
})

describe('natural ground', () => {
  it('is taken at once, as always, with or without a tool', async () => {
    await openSurveyed()
    const [c1, c2] = naturalCells(2)
    useTerrain.setState({ inventory: { ...T().inventory, slot: 8 } })
    expect(T().mine(hitAt(c1))).toBe(true)
    expect(terrainSession!.world.blockCs(c1[0], c1[1], c1[2])).toBe(EMPTY)
    useTerrain.setState({ inventory: hold(withHammer(T().inventory), HAMMER_ID) })
    expect(T().mine(hitAt(c2))).toBe(true)
    expect(terrainSession!.world.blockCs(c2[0], c2[1], c2[2])).toBe(EMPTY)
    expect(play.mock.calls.map((x) => x[0])).not.toContain('hammerClang')
  })
})

describe('the Hammer falls out', () => {
  it('on the third take, where the block stood; picked up, it is on the bar for good', async () => {
    await openSurveyed()
    useTerrain.setState({ inventory: emptyInventory() })
    const cells = naturalCells(3)
    T().mine(hitAt(cells[0])); T().mine(hitAt(cells[1]))
    expect(useHammerDrop.getState().drop).toBeNull()
    T().mine(hitAt(cells[2]))
    const d = useHammerDrop.getState().drop
    expect(d).not.toBeNull()
    expect(d!.at).toEqual([cells[2][0] + 0.5, cells[2][1] + 0.5, cells[2][2] + 0.5])
    collectHammer()
    expect(useHammerDrop.getState().drop).toBeNull()
    expect(T().inventory.hammer).toBe('found')
    expect(T().inventory.hotbar).toContain(HAMMER_ID)
  })

  it('never with the Compiler', async () => {
    await openSurveyed()
    useTerrain.setState({ inventory: withCompiler(emptyInventory()) })
    for (const c of naturalCells(4)) T().mine(hitAt(c))
    expect(useHammerDrop.getState().drop).toBeNull()
  })

  it('on a preview with ?hammer=again, out of every third take even once it is yours; never without it', async () => {
    await openSurveyed()
    useTerrain.setState({ inventory: emptyInventory() })
    again.on = true
    try {
      const cells = naturalCells(9)
      for (const c of cells.slice(0, 3)) T().mine(hitAt(c))
      expect(useHammerDrop.getState().drop).not.toBeNull()
      collectHammer()
      expect(T().inventory.hammer).toBe('found')
      T().mine(hitAt(cells[3])); T().mine(hitAt(cells[4]))
      expect(useHammerDrop.getState().drop).toBeNull()
      T().mine(hitAt(cells[5]))
      const d = useHammerDrop.getState().drop
      expect(d!.at).toEqual([cells[5][0] + 0.5, cells[5][1] + 0.5, cells[5][2] + 0.5])
      // Yours already, it still lies there until picked up; picked up, the bar is as it was.
      forgetStaleDrop()
      expect(useHammerDrop.getState().drop).not.toBeNull()
      const bar = [...T().inventory.hotbar]
      collectHammer()
      expect(T().inventory.hotbar).toEqual(bar)
      again.on = false
      for (const c of cells.slice(6, 9)) T().mine(hitAt(c))
      expect(useHammerDrop.getState().drop).toBeNull()
    } finally {
      again.on = false
    }
  })

  it('a player past the third take finds it due on the next visit', async () => {
    kvSet(takesKey(A), '12')
    await openSurveyed()
    useTerrain.setState({ inventory: emptyInventory() })
    expect(dueOnVisit()).toBe(true)
    useTerrain.setState({ inventory: withHammer(emptyInventory()) })
    expect(dueOnVisit()).toBe(false)
  })
})

describe('picked up with the bar full', () => {
  it('is in the bag, the bar as it was, and the line says where', async () => {
    await openSurveyed()
    const inv = emptyInventory()
    const full = { ...inv, hotbar: inv.hotbar.map((_, i) => 2 + i), counts: Object.fromEntries(inv.hotbar.map((_, i) => [2 + i, 1])) }
    useTerrain.setState({ inventory: full })
    collectHammer()
    expect(T().inventory.hammer).toBe('found')
    expect(T().inventory.hotbar).toEqual(full.hotbar)
    expect(T().message).toBe('The Hammer is in your bag.')
  })
})

describe('edges (code review of #1609)', () => {
  it('a field left before the blow: no clang in the next one', async () => {
    await openSurveyed()
    const c = placeOne()
    useTerrain.setState({ inventory: hold(withHammer(T().inventory), HAMMER_ID) })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(T().mine(hitAt(c))).toBe(true)
    const was = terrainSession!
    setTerrainSession({ ...terrainSession! } as TerrainSession)
    vi.advanceTimersByTime(HIT_IMPACT_MS)
    expect(play.mock.calls.map((x) => x[0])).not.toContain('hammerClang')
    // Nothing taken either: the block stays where it was.
    expect(was.world.blockCs(c[0], c[1], c[2])).toBe(2)
  })

  it('struck twice before the first blow: taken once, counted as mined once', async () => {
    await openSurveyed()
    const c = placeOne()
    useTerrain.setState({ inventory: hold(withHammer(T().inventory), HAMMER_ID) })
    const mined = T().tally.mined
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(T().mine(hitAt(c))).toBe(true)
    vi.advanceTimersByTime(HIT_IMPACT_MS / 2)
    // The block still stands until the blow, so a second hit swings at it too.
    expect(T().mine(hitAt(c))).toBe(true)
    vi.advanceTimersByTime(HIT_IMPACT_MS * 2)
    expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(EMPTY)
    expect(T().tally.mined).toBe(mined + 1)
    const o = terrainSession!.world.origin
    const key = `${o.x + BigInt(c[0])},${o.y + BigInt(c[1])},${o.z + BigInt(c[2])},0`
    expect(useQuarry.getState().drops.filter((d) => d.key === key)).toHaveLength(1)
  })

  it('a Hammer lying in a field you left is gone', async () => {
    await openSurveyed()
    useTerrain.setState({ inventory: emptyInventory() })
    dropHammer(terrainSession!, [1.5, 2.5, 3.5])
    forgetStaleDrop(terrainSession)
    expect(useHammerDrop.getState().drop).not.toBeNull()
    forgetStaleDrop({ ...terrainSession! } as TerrainSession)
    expect(useHammerDrop.getState().drop).toBeNull()
  })

  it('one Hammer lying at a time: a later take never moves it', async () => {
    await openSurveyed()
    useTerrain.setState({ inventory: emptyInventory() })
    const cells = naturalCells(4)
    for (const c of cells.slice(0, 3)) T().mine(hitAt(c))
    const first = useHammerDrop.getState().drop!.at
    T().mine(hitAt(cells[3]))
    expect(useHammerDrop.getState().drop!.at).toEqual(first)
  })

  it('PLACE with the Hammer in hand places the first block you carry, and never picks up a flare', async () => {
    await openSurveyed()
    const [x, y, z] = naturalCells(1)[0]
    T().carry(2, 3)
    useTerrain.setState({ inventory: hold(withHammer(T().inventory), HAMMER_ID) })
    expect(T().place(hitAt([x, y, z]), undefined)).toBe(true)
    expect(terrainSession!.world.blockCs(x, y + 1, z)).toBe(2)
    expect(T().inventory.counts[2]).toBe(2)
    expect(pickUpHand(T().inventory, HAMMER_ID)).toBe(false)
  })
})
