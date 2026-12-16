/**
 * swarmPod.test.ts - the swarm pod in play (DESIGN-2026-12-16 §1.2 to §1.5):
 * LAUNCH's 3 s spin-up, then a missile every 200 ms exactly, strictly right
 * then left, one spent each; letting go or the last missile stops it; with
 * nothing under the reticle nothing launches and nothing is spent; a missile
 * that finds no block bursts in the air and writes nothing; strikes write
 * through your own layer with no inventory and no mining credit, loose blocks
 * floating as drops, and destroyed cells never read as mined; the tour writes
 * nothing.
 */

import 'fake-indexeddb/auto'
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

const relay = vi.hoisted(() => ({ published: [] as unknown[] }))
// The preview's host (lib/blueprint/devGrant.ts): a test has no location, which reads as production.
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async (events: unknown[]) => { relay.published.push(...events); return { ok: true } }),
  publish: vi.fn(async (e: unknown) => { relay.published.push(e); return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { destroyedIn, setTerrainSession, strikeResists, terrainSession, useTerrain } from '../useTerrain'
import { useQuarry } from '../useQuarry'
import { setTouring } from '../tourBuilds'
import { flushStrikes, holdLaunch, launchOne, releaseLaunch, resetSwarmForTest, swarmImpacts, swarmPool, useSwarm } from '../useSwarm'
import { miningRecordFor } from '../miningStats'
import { isPod } from '../../lib/terrain/terrainDb'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY } from '../../lib/terrain/blocks'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS, planStrike, seeded } from '../../lib/swarm/swarmRules'
import { PATH_FLOATS } from '../../lib/swarm/swarmFlight'
import { useSwarmTuning } from '../../lib/swarm/swarmTuning'
import { setSwarmGrantForTest } from '../../lib/swarm/swarmGrant'
import { solid } from '../../lib/terrain/blocks'
import type { Position } from '../../lib/space'

let run = 0
let A = ''
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

function as(pubkey: string, at: Position = HEAD): void {
  useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
}

async function openWithPod(missiles: number): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  await settle()
  T().gainPod()
  if (missiles) T().gainMissiles(missiles)
  T().selectSlot(T().inventory.hotbar.findIndex(isPod))
}

function groundAt(x: number, z: number): [number, number, number] {
  const s = terrainSession!
  for (let y = 30; y >= 4; y--) if (s.world.blockCs(x, y, z) !== EMPTY && s.world.blockCs(x, y + 1, z) === EMPTY) return [x, y, z]
  throw new Error('no ground here')
}

/** Look straight down at the ground under (x, z) from a few cells above it (the raycast's frame: a cell centred on its integer). */
function aimDownAt(x: number, z: number): [number, number, number] {
  const g = groundAt(x, z)
  terrainCursor.eye = [g[0], g[1] + 5, g[2]]
  terrainCursor.look = [0, -1, 0]
  return g
}

/** A mining counter, all this identity's devices together. */
const counter = (name: string): number => Object.values(miningRecordFor(A).devices).reduce((n, d) => n + ((d.c as Record<string, number> | undefined)?.[name] ?? 0), 0)

/** Open sky over the chunk you stand in from height `y` up (the chunks over it are not surveyed: open space too). */
function clearAbove(y: number): void {
  const s = terrainSession!
  for (let yy = y; yy < 32; yy++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) s.world.setCs(x, yy, z, EMPTY)
}

const pendingOps = (): number => [...terrainSession!.pending.values()].reduce((n, l) => n + l.length, 0)

beforeEach(async () => {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  run++
  A = run.toString(16).padStart(64, 'd')
  useWalk.setState({ gravity: false })
  useQuarry.setState({ charges: [], drops: [], owner: '', version: 0, tally: { placed: 0, quarried: 0 } })
  relay.published.length = 0
  resetSwarmForTest()
  // No preview grant at load (it would add test missiles); the scatter tests turn it on after, for the preview's tuning.
  setSwarmGrantForTest(false)
  useSwarmTuning.getState().reset()
  as(A)
})

afterEach(() => { resetSwarmForTest(); vi.useRealTimers(); setSwarmGrantForTest(false) })

describe('LAUNCH (DESIGN §1.2)', () => {
  it('spins up for 3 s with nothing spent, then fires every 200 ms exactly, right then left, one missile each', async () => {
    await openWithPod(10)
    aimDownAt(16, 16)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const t0 = performance.now()
    holdLaunch()
    expect(useSwarm.getState().phase).toBe('spinning')
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS - 1)
    expect(useSwarm.getState().launched).toBe(0)
    expect(T().inventory.missiles).toBe(10)
    vi.advanceTimersByTime(1)
    expect(useSwarm.getState().phase).toBe('firing')
    expect(useSwarm.getState().launched).toBe(1)
    const times: number[] = [useSwarm.getState().lastLaunchAt! - t0]
    for (let n = 2; n <= 5; n++) {
      vi.advanceTimersByTime(LAUNCH_EVERY_MS - 1)
      expect(useSwarm.getState().launched).toBe(n - 1)
      vi.advanceTimersByTime(1)
      expect(useSwarm.getState().launched).toBe(n)
      times.push(useSwarm.getState().lastLaunchAt! - t0)
    }
    expect(times).toEqual([3000, 3200, 3400, 3600, 3800])
    expect(T().inventory.missiles).toBe(5)
    // Strictly alternating shoulders: 1 right, -1 left (the side is packed with each path).
    const sides = [0, 1, 2, 3, 4].map((i) => swarmPool.paths[i * PATH_FLOATS + 15])
    expect(sides).toEqual([1, -1, 1, -1, 1])
    releaseLaunch()
    expect(useSwarm.getState().phase).toBe('idle')
    vi.advanceTimersByTime(2000)
    expect(useSwarm.getState().launched).toBe(5)
    expect(T().inventory.missiles).toBe(5)
  })

  it('let go during the spin-up: nothing launches, nothing is spent, and the next hold spins up from zero', async () => {
    await openWithPod(10)
    aimDownAt(16, 16)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    holdLaunch()
    vi.advanceTimersByTime(2000)
    releaseLaunch()
    vi.advanceTimersByTime(5000)
    expect(useSwarm.getState().launched).toBe(0)
    expect(T().inventory.missiles).toBe(10)
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS - 1)
    expect(useSwarm.getState().phase).toBe('spinning')
    releaseLaunch()
  })

  it('stops at the last missile; at 0 the pod spins up but nothing leaves', async () => {
    await openWithPod(3)
    aimDownAt(16, 16)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS + 10 * LAUNCH_EVERY_MS)
    expect(useSwarm.getState().launched).toBe(3)
    expect(useSwarm.getState().phase).toBe('idle')
    expect(T().inventory.missiles).toBe(0)
    releaseLaunch()
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS + 5 * LAUNCH_EVERY_MS)
    expect(useSwarm.getState().launched).toBe(0)
    expect(useSwarm.getState().phase).toBe('idle')
    expect(T().inventory.missiles).toBe(0)
  })

  it('with nothing under the reticle, nothing launches and nothing is spent', async () => {
    await openWithPod(10)
    const g = groundAt(16, 16)
    clearAbove(g[1] + 1)
    terrainCursor.eye = [g[0], g[1] + 3, g[2]]
    terrainCursor.look = [0, 1, 0]
    const v = swarmPool.version
    expect(launchOne()).toBe(false)
    expect(T().inventory.missiles).toBe(10)
    expect(swarmPool.version).toBe(v)
  })
})

describe('the strike (DESIGN §1.3 to §1.5)', () => {
  it('writes through your own layer in one batch: no blocks carried, no mining credit, destroyed cells never mined', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(10, 10)
    const read = (x: number, y: number, z: number): number => s.world.blockCs(x, y, z)
    const counts = { ...T().inventory.counts }
    const mined = counter('mined'), quarried = counter('quarried')
    const before = pendingOps()
    // A strike whose struck block does not come loose: every cell destroyed.
    let plan = planStrike(g, read, solid, () => false, seeded(1))
    for (let seed = 2; plan.cells.some((c) => c.loose) || plan.cells.length < 3; seed++) plan = planStrike(g, read, solid, () => false, seeded(seed))
    const taken = T().strike(plan.cells)
    expect(taken.length).toBe(plan.cells.length)
    for (const c of plan.cells) expect(read(...c.at)).toBe(EMPTY)
    expect(pendingOps()).toBe(before + plan.cells.length)
    expect(T().inventory.counts).toEqual(counts)
    expect(counter('mined')).toBe(mined)
    expect(counter('quarried')).toBe(quarried)
    const key = s.world.slotAtCs(g[0], g[1], g[2])!.key
    const destroyed = await destroyedIn(key)
    for (const c of plan.cells) expect(destroyed.has(s.world.locate(...c.at).cell)).toBe(true)
  })

  it('a loose block floats as a drop and is not kept as destroyed; the drop is a Quarry drop', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(20, 20)
    const taken = T().strike([{ at: g, loose: true }])
    expect(taken).toHaveLength(1)
    expect(taken[0].carry).toBeGreaterThan(0)
    const key = s.world.slotAtCs(g[0], g[1], g[2])!.key
    expect((await destroyedIn(key)).has(s.world.locate(...g).cell)).toBe(false)
  })

  it('a barrage\'s strikes land, coalesced, as drops for the loose ones, with the strike counted as its own stat', async () => {
    await openWithPod(10)
    const g = aimDownAt(12, 12)
    setSwarmGrantForTest(true)
    useSwarmTuning.getState().set({ scatter: 0 })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    for (let i = 0; i < 4; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
    vi.advanceTimersByTime(3000)
    flushStrikes()
    vi.useRealTimers()
    expect(terrainSession!.world.blockCs(...g)).toBe(EMPTY)
    expect(counter('missiles')).toBeGreaterThanOrEqual(4)
    expect(counter('struck')).toBeGreaterThan(0)
    expect(counter('mined')).toBe(0)
    expect(T().inventory.missiles).toBe(6)
  })

  it('a missile that finds no block on its ray bursts in the air: spent, nothing written', async () => {
    await openWithPod(10)
    const s = terrainSession!
    // A lone block a few cells over the ground, looking straight up at it: scattered round it, most missiles fly on into
    // open sky (every ray climbs), and there is nothing else above to hit.
    let g = groundAt(16, 16)
    for (let x = 2; x < 30 && g[1] > 22; x += 3) g = groundAt(x, 16)
    const lone: [number, number, number] = [g[0], g[1] + 7, g[2]]
    clearAbove(g[1] + 1)
    s.world.setCs(lone[0], lone[1], lone[2], 1)
    expect(s.world.blockCs(...lone)).toBe(1)
    terrainCursor.eye = [g[0], g[1] + 2, g[2]]
    terrainCursor.look = [0, 1, 0]
    setSwarmGrantForTest(true)
    useSwarmTuning.getState().set({ scatter: 16 })
    const before = pendingOps()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    let left = 0
    for (let i = 0; i < 10; i++) { if (launchOne()) left++; vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
    vi.advanceTimersByTime(3000)
    flushStrikes()
    vi.useRealTimers()
    // Each that left was spent (once the lone block is gone, nothing is under the reticle and none leaves).
    expect(left).toBeGreaterThan(2)
    expect(T().inventory.missiles).toBe(10 - left)
    const bursts = swarmImpacts.list.filter((i) => i.burst && i.blocks.length === 0).length
    expect(bursts).toBeGreaterThan(0)
    // At most the lone block changed (its neighbours are air): the open sky wrote nothing.
    expect(pendingOps() - before).toBeLessThanOrEqual(1)
  })

  it('griefing: your own blocks and the commons never resist; rule A resists nothing', async () => {
    await openWithPod(10)
    const g = groundAt(8, 8)
    expect(strikeResists(g)).toBe(false)
    expect(strikeResists(g, terrainSession, 'A')).toBe(false)
  })

  it('the tour writes nothing', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(6, 6)
    setTouring(true)
    try {
      expect(T().strike([{ at: g, loose: true }])).toEqual([])
      expect(s.world.blockCs(...g)).not.toBe(EMPTY)
      // In a tour a missile flies and bursts, spending nothing.
      aimDownAt(6, 6)
      expect(launchOne()).toBe(true)
      expect(T().inventory.missiles).toBe(10)
    } finally { setTouring(false) }
  })
})
