/**
 * featsTerrain.test.ts: FEATS' events at TERRAIN's real code paths (store/useTerrain.ts survey, mine; store/useQuarry.ts
 * detonate): a survey says how many different rare blocks the chunk's ground holds; a Quarry Charge that goes off is
 * heard once; a chunk whose ground you mine out to the last block (by taking, a smash with the Compiler or the Hammer,
 * a charge or a missile, over holes you did not dig too) is heard as swept once, never for a block placed and taken
 * down again, and never during a tutorial run; a chunk mined out before is heard when it is drawn. IndexedDB is fake-indexeddb; the relay is mocked.
 */

import 'fake-indexeddb/auto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const publishMany = vi.fn(async () => ({ ok: true }))
// A chunk far east of where these tests stand has thin ground (a 4 by 4 column of it), so a test can dig one out to its
// last block in a few hundred changes (CLEAN SWEEP).
vi.mock('../../lib/terrain/generate', async (orig) => {
  const real = await orig<typeof import('../../lib/terrain/generate')>()
  return {
    ...real,
    generate: (...a: Parameters<typeof real.generate>) => {
      const g = real.generate(...a)
      if (a[0].x - 0x1234567890abcdef12350n < 0x8000n) return g
      const blocks = g.blocks.slice()
      for (let c = 0; c < blocks.length; c++) { const x = c & 31, z = (c >> 5) & 31; if (x < 12 || x > 15 || z < 12 || z > 15) blocks[c] = 0 }
      return { ...g, blocks }
    },
  }
})
// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
vi.mock('../../lib/hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../lib/hammer/hammerRules')>()), takeRule: () => 'take' }))
vi.mock('../../lib/relay', () => ({
  publishMany: (...a: unknown[]) => publishMany(...(a as [])),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, terrainSession, terrainShareHost, useTerrain } from '../useTerrain'
import { baseShown } from '../terrainShare'
import { miningRecordFor, onMining, resetMiningStats, setMiningDeps, type MiningEvent } from '../miningStats'
import { featsFor, resetFeatsForTest, startFeats } from '../useFeats'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY } from '../../lib/terrain/blocks'
import { rareKindsIn, sweptBy } from '../../lib/feats/ground'
import { totalsOf } from '../../lib/miningRecord'
import { useQuarry } from '../useQuarry'
import { isQuarry } from '../../lib/terrain/terrainDb'
import type { RayHit } from '../../lib/terrain/raycast'

let identityNo = 0
let A = ''
let tutorial = false
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const hitAt = (dx: number, dy: number, dz: number): RayHit => ({ cell: [dx, dy, dz], normal: [0, 1, 0], distance: 1 })
const heard: MiningEvent[] = []
let stop: (() => void) | null = null

/** Where the thin ground is (the generate mock above). */
const THIN = { ...HEAD, x: HEAD.x + 0x10000n }

async function openSurveyed(at = HEAD): Promise<string> {
  if (at !== HEAD) useCyberspace.setState({ position: { ...at }, cursor: { ...at }, anchor: { ...at } })
  await T().enter()
  const key = chunkKey(chunkOf(at.x, at.y, at.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  return key
}

/** A block of the ground within reach that mine() takes, as [x, y, z], and its cell in the chunk. */
function aGroundBlock(key: string): { at: [number, number, number]; cell: number } {
  const s = terrainSession!
  const slot = s.world.slotByKey(key)!
  for (let y = 1; y < 32; y++) for (let z = 8; z < 24; z++) for (let x = 8; x < 24; x++) {
    const id = s.world.blockCs(x, y, z)
    if (id === EMPTY) continue
    const at = s.world.locate(x, y, z)
    if (at.slot !== slot || slot.generated![at.cell] !== id) continue
    return { at: [x, y, z], cell: at.cell }
  }
  throw new Error('no ground block in reach')
}

const store = new Map<string, string>()
beforeAll(() => {
  setMiningDeps({
    self: () => useCyberspace.getState().identity.pubkey,
    tutorial: () => tutorial,
    live: () => false,
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) }, removeItem: (k) => { store.delete(k) } },
    prefs: null,
  })
})
afterAll(() => { setMiningDeps(null); resetFeatsForTest(); stop?.() })

beforeEach(async () => {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  useCyberspace.setState({ walking: false })
  resetMiningStats()
  resetFeatsForTest()
  tutorial = false
  identityNo++
  A = identityNo.toString(16).padStart(64, 'e')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
  startFeats()
  stop?.()
  heard.length = 0
  stop = onMining((ev) => { heard.push(ev) })
  publishMany.mockClear()
})

describe('FEATS hears TERRAIN', () => {
  it('a survey says how many different rare blocks the ground holds, and feeds the run once', async () => {
    const key = await openSurveyed()
    const surveys = heard.filter((e) => e.type === 'survey')
    expect(surveys).toHaveLength(1)
    const rare = rareKindsIn(terrainSession!.world.slotByKey(key)!.generated)
    expect(surveys[0]).toMatchObject({ type: 'survey', chunk: key, rare })
    expect(featsFor(A).n.run).toBe(rare > 0 ? 1 : 0)
    expect(featsFor(A).runAt).toBeGreaterThan(0)
  })

  it('the last block of the ground mined out is a sweep, counted once; a block placed and taken down again is not another', async () => {
    const key = await openSurveyed()
    const s = terrainSession!
    const slot = s.world.slotByKey(key)!
    // Mining one block of a full chunk sweeps nothing.
    const first = aGroundBlock(key)
    expect(T().mine(hitAt(...first.at))).toBe(true)
    expect(heard.some((e) => e.type === 'sweep')).toBe(false)
    // Everything else dug out before (as the player's own layer would hold it), but for one block of the ground.
    const keep = aGroundBlock(key)
    const ground = slot.generated![keep.cell]
    for (let i = 0; i < slot.own!.length; i++) if (i !== keep.cell) { slot.own![i] = EMPTY; slot.blocks![i] = EMPTY }
    expect(T().mine(hitAt(...keep.at))).toBe(true)
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    expect(featsFor(A).n.sweeps).toBe(1)
    // A block of another kind standing there, taken down: the chunk is bare again, and it is no sweep.
    const other = ground === 1 ? 2 : 1
    slot.blocks![keep.cell] = other; slot.own![keep.cell] = other
    expect(T().mine(hitAt(...keep.at))).toBe(true)
    expect(heard.filter((e) => e.type === 'sweep')).toHaveLength(1)
    // The ground's own kind put back and mined again: the same chunk, which counts once.
    slot.blocks![keep.cell] = ground; slot.own![keep.cell] = ground
    expect(T().mine(hitAt(...keep.at))).toBe(true)
    expect(featsFor(A).n.sweeps).toBe(1)
    // A sweep is never written to MINING's record.
    expect(Object.keys(totalsOf(miningRecordFor(A)).c)).not.toContain('sweeps')
  })

  it('a block the player placed does not stand in the way: the sweep counts when the last ground block goes, and not again when the placed one is taken down', async () => {
    const key = await openSurveyed()
    const slot = terrainSession!.world.slotByKey(key)!
    const keep = aGroundBlock(key)
    for (let i = 0; i < slot.own!.length; i++) if (i !== keep.cell) { slot.own![i] = EMPTY; slot.blocks![i] = EMPTY }
    // A pillar to stand on, of a kind the ground did not put there, in another cell.
    const pillar = keep.cell === 0 ? 1 : 0
    const placed = slot.generated![pillar] === 1 ? 2 : 1
    slot.own![pillar] = placed; slot.blocks![pillar] = placed
    expect(T().mine(hitAt(...keep.at))).toBe(true)
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    expect(featsFor(A).n.sweeps).toBe(1)
    // Taking the pillar down is not the ground's block going: no second sweep.
    expect(sweptBy(slot, pillar, placed)).toBe(false)
    // And a ground block still standing anywhere means it is not swept yet.
    const g = { generated: [3, 3, 0, 5], revision: 2, own: [0, 3, 7, 0] }
    expect(sweptBy(g, 0, 3)).toBe(false)
    expect(sweptBy({ ...g, own: [0, 0, 7, 0] }, 1, 3)).toBe(true)
    expect(sweptBy({ ...g, own: [0, 0, 7, 0], revision: 0 }, 1, 3)).toBe(false)
    expect(sweptBy({ ...g, own: [0, 0, 7, 0] }, 2, 7)).toBe(false)
  })

  it('a smash (the Compiler, the Hammer) that takes the last ground block is a sweep', async () => {
    const key = await openSurveyed()
    const slot = terrainSession!.world.slotByKey(key)!
    const keep = aGroundBlock(key)
    for (let i = 0; i < slot.own!.length; i++) if (i !== keep.cell) { slot.own![i] = EMPTY; slot.blocks![i] = EMPTY }
    expect(T().clear([keep.at])).toBeNull()
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    expect(featsFor(A).n.sweeps).toBe(1)
  })

  it('a missile that takes the last ground block is a sweep', async () => {
    const key = await openSurveyed()
    const slot = terrainSession!.world.slotByKey(key)!
    const keep = aGroundBlock(key)
    for (let i = 0; i < slot.own!.length; i++) if (i !== keep.cell) { slot.own![i] = EMPTY; slot.blocks![i] = EMPTY }
    expect(T().strike([{ at: keep.at, loose: true }])).toHaveLength(1)
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    expect(featsFor(A).n.sweeps).toBe(1)
  })

  it('taking and smashing mixed: the chunk is swept by whichever takes its last ground block', async () => {
    const key = await openSurveyed()
    const slot = terrainSession!.world.slotByKey(key)!
    // Some taken by hand, some smashed, as they come.
    const a = aGroundBlock(key)
    expect(T().mine(hitAt(...a.at))).toBe(true)
    const b = aGroundBlock(key)
    expect(T().clear([b.at])).toBeNull()
    expect(slot.own![b.cell]).toBe(EMPTY)
    expect(heard.some((e) => e.type === 'sweep')).toBe(false)
    // The rest dug before, but for two; one smashed, then the last taken.
    const keep = aGroundBlock(key)
    let other = -1
    for (let i = 0; i < slot.own!.length; i++) if (i !== keep.cell && slot.generated![i] !== EMPTY && other < 0 && i !== a.cell && i !== b.cell) other = i
    for (let i = 0; i < slot.own!.length; i++) if (i !== keep.cell) { slot.own![i] = EMPTY; slot.blocks![i] = EMPTY }
    slot.own![other] = slot.generated![other]; slot.blocks![other] = slot.generated![other]
    expect(T().mine(hitAt(...keep.at))).toBe(true)
    expect(heard.some((e) => e.type === 'sweep')).toBe(false)
    const x = other & 31, z = (other >> 5) & 31, y = other >> 10
    const origin = terrainSession!.world.locate(...keep.at)
    expect(origin.slot).toBe(slot)
    const at: [number, number, number] = [keep.at[0] - (keep.cell & 31) + x, keep.at[1] - (keep.cell >> 10) + y, keep.at[2] - ((keep.cell >> 5) & 31) + z]
    expect(terrainSession!.world.locate(...at).cell).toBe(other)
    expect(T().clear([at])).toBeNull()
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    expect(featsFor(A).n.sweeps).toBe(1)
  })

  it('holes someone else dug count as dug: the last block taken over them is a sweep', async () => {
    const key = await openSurveyed()
    const slot = terrainSession!.world.slotByKey(key)!
    expect(baseShown(key)).not.toBeNull()
    const keep = aGroundBlock(key)
    // Every other cell stands empty, yet the player's own blocks still hold the ground there: none of it was theirs to dig.
    for (let i = 0; i < slot.blocks!.length; i++) if (i !== keep.cell) slot.blocks![i] = EMPTY
    expect(T().mine(hitAt(...keep.at))).toBe(true)
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    expect(featsFor(A).n.sweeps).toBe(1)
  })

  it('a chunk mined out before is counted when it is first drawn on the next visit', async () => {
    const key = await openSurveyed(THIN)
    const slot = terrainSession!.world.slotByKey(key)!
    const [ox, oy, oz] = slot.off
    const all: Array<[number, number, number]> = []
    for (let c = 0; c < slot.generated!.length; c++) if (slot.generated![c] !== EMPTY && slot.blocks![c] !== EMPTY) all.push([32 * ox + (c & 31), 32 * oy + (c >> 10), 32 * oz + ((c >> 5) & 31)])
    expect(all.length).toBeGreaterThan(0)
    expect(all.length).toBeLessThan(600)
    expect(T().clear(all)).toBeNull()
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    await T().exit()
    // A new visit, its field made afresh from what this device kept.
    setTerrainSession(null)
    useTerrain.setState({ active: false, loading: false })
    heard.length = 0
    // Back: the chunk is built from what was kept, with no ground left in it, and told as swept (counted once still).
    await T().enter()
    await vi.waitFor(() => expect(terrainSession!.world.slotByKey(key)?.own).toBeTruthy(), { timeout: 20_000 })
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    expect(featsFor(A).n.sweeps).toBe(1)
  }, 60_000)

  it('a chunk mined out before is counted when it is drawn, once; one with ground left is not', async () => {
    const key = await openSurveyed()
    const slot = terrainSession!.world.slotByKey(key)!
    // Drawn with ground in it: nothing.
    terrainShareHost.redisplay(key)
    expect(heard.some((e) => e.type === 'sweep')).toBe(false)
    // Dug out to the last block before (its last one smashed, say, which an earlier version never counted).
    for (let i = 0; i < slot.own!.length; i++) slot.own![i] = EMPTY
    terrainShareHost.redisplay(key)
    expect(heard.filter((e) => e.type === 'sweep')).toEqual([{ type: 'sweep', chunk: key }])
    expect(featsFor(A).n.sweeps).toBe(1)
    terrainShareHost.redisplay(key)
    expect(heard.filter((e) => e.type === 'sweep')).toHaveLength(1)
    expect(featsFor(A).n.sweeps).toBe(1)
  })

  /** A Quarry Charge placed as the game places it, on the ground at (6, y, 6). */
  function placeCharge(): boolean {
    const s = terrainSession!
    let g: [number, number, number] | null = null
    for (let y = 30; y >= 4 && !g; y--) if (s.world.blockCs(6, y, 6) !== EMPTY && s.world.blockCs(6, y + 1, 6) === EMPTY) g = [6, y, 6]
    T().selectSlot(T().inventory.hotbar.findIndex(isQuarry))
    return !!g && T().place({ cell: g, normal: [0, 1, 0], distance: 2 })
  }

  it('a Quarry Charge that goes off is heard once, and counts after the charges placed before', async () => {
    await openSurveyed()
    T().gainCharges(7)
    expect(placeCharge()).toBe(true)
    expect(heard.some((e) => e.type === 'detonate')).toBe(false)
    await useQuarry.getState().detonate(useQuarry.getState().charges[0].id)
    // Heard once its blast is stored.
    await vi.waitFor(() => expect(heard.filter((e) => e.type === 'detonate')).toHaveLength(1))
    expect(featsFor(A).n).toMatchObject({ blast0: 0, blasts: 1 })
    expect(Object.keys(totalsOf(miningRecordFor(A)).c)).not.toContain('detonate')
    expect(publishMany).not.toHaveBeenCalled()
  })

  it('nothing is heard during a tutorial run', async () => {
    tutorial = true
    await openSurveyed()
    T().gainCharges(1)
    if (useQuarry.getState().arm([6, 10, 6])) await useQuarry.getState().detonate(useQuarry.getState().charges[0].id)
    const b = aGroundBlock(chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0)))
    T().mine(hitAt(...b.at))
    expect(heard).toHaveLength(0)
    expect(featsFor(A).n).toMatchObject({ run: 0, blasts: 0, sweeps: 0 })
  })
})
