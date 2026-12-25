/**
 * salvageSmash.test.ts: Salvage on the Compiler through TERRAIN's real smash (lib/blueprint/smashRun.ts strike): what
 * floats back, when nothing does, what is kept through a reload, what counts once it is picked up, and the prize to
 * the bag to the tool. IndexedDB is fake-indexeddb; the relay is mocked.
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
const host = vi.hoisted(() => ({ preview: false }))
vi.mock('../../blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../blueprint/devGrant')>()), previewHost: () => host.preview }))
vi.mock('../../relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../../../store/useCyberspace'
import { useWalk } from '../../../store/useWalk'
import { salvageTierNow, setTerrainSession, terrainSession, useTerrain } from '../../../store/useTerrain'
import { blastAt, useQuarry } from '../../../store/useQuarry'
import { useBlueprints } from '../../../store/useBlueprints'
import { inventoryRecordFor } from '../../../store/inventorySync'
import { strike, takeToy } from '../../blueprint/smashRun'
import { arrangementFrom } from '../../blueprint/arrangement'
import { cellIndex, type Arrangement } from '../../blueprint/format'
import { COMPILER_RECIPE, GRIDSTONE, QUARRY_CHARGE_RECIPE, SALVAGE_1_RECIPE, SALVAGE_2_RECIPE } from '../../blueprint/recipes'
import { openBlueprintDb, readToys } from '../../blueprint/blueprintDb'
import { floatOldReturns, openTerrainDb } from '../../terrain/terrainDb'
import { chunkKey, chunkOf } from '../../terrain/coords'
import { EMPTY } from '../../terrain/blocks'
import { BLAST_SIDE, DROPS_MOST, PLUS_BLAST_SIDE, blastCells, dropBlocks, salvagedCells } from '../../terrain/quarry'
import { foldStored } from '../../terrain/chunkStore'
import { putBlocks } from '../../../store/__tests__/fixtures/putBlocks'
import { CELLS_NEEDED, fitName, madeName, salvageProgress, salvageState } from '../salvage'

let run = 0
let A = ''
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const drops = () => useQuarry.getState().drops
const O = [18, 14, 18] as const

async function open(): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
}

/** Put `tier` on the Compiler, as making and fitting each did. */
function fitted(tier: 0 | 1 | 2 | 3): void {
  T().gainCompiler()
  for (let t = 1; t <= tier; t++) { T().gainSalvage(t as 1 | 2 | 3, `prize-${t}`); expect(T().fitSalvage('compiler')).toBe(t) }
  expect(salvageTierNow('compiler')).toBe(tier)
}

/** `a` built in open air with a gap all round; its cells. */
function build(a: Arrangement): Array<[number, number, number]> {
  const s = terrainSession!
  const room: Array<[number, number, number]> = []
  for (let x = -2; x <= a.size[0] + 1; x++) for (let y = -2; y <= a.size[1] + 1; y++) for (let z = -2; z <= a.size[2] + 1; z++) room.push([O[0] + x, O[1] + y, O[2] + z])
  expect(T().clear(room)).toBeNull()
  const out: Array<[number, number, number]> = [], put: Array<[number, number, number, number]> = []
  for (let x = 0; x < a.size[0]; x++) for (let y = 0; y < a.size[1]; y++) for (let z = 0; z < a.size[2]; z++) {
    const id = a.cells[cellIndex(a.size, x, y, z)]
    if (!id) continue
    // Placed by you: in your own layer too, which is what mining it carries.
    put.push([O[0] + x, O[1] + y, O[2] + z, id])
    out.push([O[0] + x, O[1] + y, O[2] + z])
  }
  putBlocks(s, foldStored, put)
  return out
}

/** A natural block well inside the ground. */
function ground(): [number, number, number] {
  const s = terrainSession!
  for (let y = 2; y < 24; y++) for (let z = 6; z < 26; z++) for (let x = 6; x < 26; x++) {
    let all = true
    for (let d = -1; d <= 1 && all; d++) all = s.world.naturalCs(x + d, y, z) && s.world.naturalCs(x, y + d, z) && s.world.naturalCs(x, y, z + d)
    if (all) return [x, y, z]
  }
  throw new Error('no ground')
}

beforeEach(async () => {
  host.preview = false
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  useQuarry.setState({ charges: [], drops: [], owner: '', version: 0, tally: { placed: 0, quarried: 0 } })
  A = (++run).toString(16).padStart(64, 'e')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false } as never)
  useBlueprints.setState({ owner: A, loadedFor: A, cards: [], toys: [] })
  await open()
})
afterEach(() => { vi.unstubAllGlobals() })

describe('a smash of the ground', () => {
  it.each([[1, 0.25], [2, 0.5], [3, 0.75]] as const)('with Salvage %i, its share floats back at once: blocks that were there, none twice', async (tier, share) => {
    fitted(tier)
    const at = ground()
    const s = terrainSession!
    const before = new Map<string, number>()
    for (let x = 0; x < 32; x++) for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) { const id = s.world.blockCs(x, y, z); if (id !== EMPTY) before.set(`${x},${y},${z}`, id) }
    const done = strike(at, false)
    const back = drops()
    const gone = [...before.keys()].filter((k) => { const [x, y, z] = k.split(',').map(Number); return s.world.blockCs(x, y, z) === EMPTY })
    expect(gone.length).toBeGreaterThan(0)
    // A big smash's drops stand for several blocks each, never more of them than a Quarry Charge leaves.
    const n0 = back.reduce((n, d) => n + dropBlocks(d), 0)
    expect(Math.abs(n0 - gone.length * share)).toBeLessThanOrEqual(1)
    expect(back.length).toBeLessThanOrEqual(DROPS_MOST)
    expect(new Set(back.map((d) => d.key)).size).toBe(back.length)
    const o = s.world.origin
    // Every block it counts was one that went, none twice: natural ground, so all of them.
    const cells = back.flatMap(salvagedCells).map((c) => `${BigInt(c.x) - o.x},${BigInt(c.y) - o.y},${BigInt(c.z) - o.z}`)
    expect(cells).toHaveLength(n0)
    expect(new Set(cells).size).toBe(n0)
    const went = new Set(gone)
    expect(cells.every((c) => went.has(c))).toBe(true)
    // In the bag only once picked up, and each of them counts.
    const held = (): number => Object.values(T().inventory.counts).reduce((n, c) => n + c, 0)
    const n = held()
    expect(useQuarry.getState().collectDrops(back)).toBe(n0)
    await vi.waitFor(() => expect(held() - n).toBe(n0), 10_000)
    expect(salvageProgress(inventoryRecordFor(A))).toEqual({ cells: Math.min(CELLS_NEEDED, n0), rooms: 1 })
    await done
    expect(drops()).toEqual([])
  }, 20_000)

  it('a bare hand, and a Compiler with no Salvage, bring back nothing', async () => {
    fitted(0)
    await strike(ground(), false)
    expect(drops()).toEqual([])
    T().gainSalvage(1, 'p'); T().fitSalvage('compiler')
    await strike(ground(), true)
    expect(drops()).toEqual([])
  })

  it('what floats is kept through a closed page, its mark and its time with it', async () => {
    fitted(3)
    await strike(ground(), false)
    const kept = drops().map((d) => ({ ...d }))
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.flatMap(salvagedCells).length).toBeGreaterThan(0)
    await T().exit()
    setTerrainSession(null)
    useTerrain.setState({ active: false, loading: false })
    useQuarry.setState({ drops: [], owner: '', version: 0 })
    await T().enter()
    await vi.waitFor(() => expect(drops()).toHaveLength(kept.length), { timeout: 10_000 })
    const by = (a: { key: string }, b: { key: string }): number => (a.key < b.key ? -1 : 1)
    expect([...drops()].sort(by)).toEqual(kept.sort(by))
  }, 20_000)
})

describe('a smash of a construction', () => {
  it('that compiles returns nothing, whatever Salvage is on', async () => {
    fitted(3)
    const cells = build(COMPILER_RECIPE)
    await strike(cells[0], false)
    expect(useBlueprints.getState().toys).toHaveLength(1)
    expect(drops()).toEqual([])
  }, 15_000)

  it('that compiles nothing returns its share, after the answer, and placed blocks count toward nothing', async () => {
    fitted(3)
    const cells = build(arrangementFrom([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]].map((at) => ({ at: at as [number, number, number], id: GRIDSTONE })))!)
    const done = strike(cells[0], false)
    expect(drops()).toEqual([])
    await done
    expect(useBlueprints.getState().toys).toEqual([])
    expect(drops()).toHaveLength(3)
    expect(drops().every((d) => d.salvaged === undefined)).toBe(true)
    const n = T().inventory.counts[GRIDSTONE] ?? 0
    useQuarry.getState().collectDrops(drops())
    await vi.waitFor(() => expect(T().inventory.counts[GRIDSTONE]).toBe(n + 3), 10_000)
    expect(salvageProgress(inventoryRecordFor(A))).toEqual({ cells: 0, rooms: 0 })
  }, 15_000)
})

describe('a Quarry Charge (owner, 2026-12-25: every block of natural ground picked up counts, whatever broke it loose)', () => {
  const held = (): number => Object.values(T().inventory.counts).reduce((n, c) => n + c, 0)
  /** The blocks of natural ground in the blast round `c`, where each was (cs offsets). */
  function naturalIn(c: [number, number, number], side: number): Set<string> {
    const s = terrainSession!
    return new Set(blastCells(c, { side }).filter((p) => s.world.blockCs(p[0], p[1], p[2]) !== EMPTY && s.world.naturalCs(p[0], p[1], p[2])).map((p) => `${p[0]},${p[1]},${p[2]}`))
  }
  /** A block kind the ground of this chunk never has. */
  const foreign = (): number => {
    const g = terrainSession!.world.slotAtCs(O[0], O[1], O[2])!.generated!
    const id = [6, 10, 2, 3, 4, 5].find((k) => !g.includes(k))
    expect(id).toBeDefined()
    return id!
  }
  const where = (): string[] => {
    const o = terrainSession!.world.origin
    return drops().flatMap(salvagedCells).map((c) => `${BigInt(c.x) - o.x},${BigInt(c.y) - o.y},${BigInt(c.z) - o.z}`)
  }

  it.each([['Quarry Charge', BLAST_SIDE], ['Quarry Charge+', PLUS_BLAST_SIDE]] as const)('a %s on natural ground: every block it floats counts once picked up, with no Salvage on', async (_name, side) => {
    T().gainCompiler()
    const at = ground()
    const natural = naturalIn(at, side)
    expect(blastAt(terrainSession!, at, { side }, { ...HEAD })).toBe(true)
    const n0 = drops().reduce((n, d) => n + dropBlocks(d), 0)
    expect(n0).toBeGreaterThan(0)
    // Each block of natural ground it took is marked once, where it was.
    const cells = where()
    expect(cells).toHaveLength(n0)
    expect(new Set(cells).size).toBe(n0)
    expect(cells.every((c) => natural.has(c))).toBe(true)
    const n = held()
    expect(useQuarry.getState().collectDrops([...drops()])).toBe(n0)
    await vi.waitFor(() => expect(held() - n).toBe(n0), 10_000)
    expect(salvageProgress(inventoryRecordFor(A)).cells).toBe(Math.min(CELLS_NEEDED, n0))
  }, 30_000)

  it('on blocks you placed: none of them counts', async () => {
    T().gainCompiler()
    const box: Array<{ at: [number, number, number]; id: number }> = []
    // A kind the ground here never has: one the same as the ground under it is the refill the owner let count.
    const id = foreign()
    for (let x = 0; x < BLAST_SIDE; x++) for (let y = 0; y < BLAST_SIDE; y++) for (let z = 0; z < BLAST_SIDE; z++) box.push({ at: [x, y, z], id })
    build(arrangementFrom(box)!)
    const h = BLAST_SIDE >> 1
    expect(blastAt(terrainSession!, [O[0] + h, O[1] + h, O[2] + h], { side: BLAST_SIDE }, { ...HEAD })).toBe(true)
    expect(drops().reduce((n, d) => n + dropBlocks(d), 0)).toBe(BLAST_SIDE ** 3)
    expect(where()).toEqual([])
    const n = T().inventory.counts[id] ?? 0
    useQuarry.getState().collectDrops([...drops()])
    await vi.waitFor(() => expect(T().inventory.counts[id]).toBe(n + BLAST_SIDE ** 3), 10_000)
    expect(salvageProgress(inventoryRecordFor(A))).toEqual({ cells: 0, rooms: 0 })
  }, 30_000)

  it('on the preview\'s granted Salvage, nothing counts, as with a smash', async () => {
    vi.stubGlobal('location', { search: '?salvage=2', hostname: 'x' })
    host.preview = true
    T().gainCompiler()
    expect(salvageTierNow('compiler')).toBe(2)
    const at = ground()
    blastAt(terrainSession!, at, { side: BLAST_SIDE }, { ...HEAD })
    expect(drops().length).toBeGreaterThan(0)
    expect(where()).toEqual([])
  }, 30_000)
})

describe('a build smashed as soon as it is placed', () => {
  /** Placed by hand, block by block. */
  function byHand(a: Arrangement): [number, number, number] {
    const at: Array<[number, number, number, number]> = []
    for (let x = 0; x < a.size[0]; x++) for (let y = 0; y < a.size[1]; y++) for (let z = 0; z < a.size[2]; z++) { const id = a.cells[cellIndex(a.size, x, y, z)]; if (id) at.push([O[0] + x, O[1] + y, O[2] + z, id]) }
    for (const [x, y, z, id] of at) {
      T().carry(id, 1)
      if (!T().inventory.hotbar.includes(id)) T().assignSlot(id, 8)
      T().selectSlot(T().inventory.hotbar.indexOf(id))
      expect(T().place(null, { cell: [x, y, z], eye: null }), `${T().message}`).toBe(true)
    }
    return [at[0][0], at[0][1], at[0][2]]
  }
  const room = (): void => {
    const cells: Array<[number, number, number]> = []
    for (let x = -2; x <= 4; x++) for (let y = -2; y <= 4; y++) for (let z = -2; z <= 4; z++) cells.push([O[0] + x, O[1] + y, O[2] + z])
    expect(T().clear(cells)).toBeNull()
  }
  afterEach(() => { vi.restoreAllMocks() })

  it('and storage takes nothing', async () => {
    room()
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    await strike(byHand(COMPILER_RECIPE), false)
    expect(useBlueprints.getState().toys).toHaveLength(1)
    // Its blocks are not gone from the device yet, so the prize is not on it either; then both.
    vi.restoreAllMocks()
    const kept = async () => { const d = await openBlueprintDb(); try { return (await readToys(d, A)).length } finally { d.close() } }
    expect(await kept()).toBe(0)
    await vi.waitFor(async () => expect(await kept()).toBe(1), { timeout: 18_000 })
    expect([...terrainSession!.pending.values()].flat().some((p) => p.state)).toBe(false)
  }, 40_000)

  it('and storage is slow', async () => {
    room()
    const tx = terrainSession!.db!.transaction(['ops', 'layers', 'meta'], 'readwrite')
    let held = true
    const spin = (): void => { const q = tx.objectStore('meta').get('none'); q.onsuccess = () => { if (held) spin() } }
    spin()
    const done = strike(byHand(COMPILER_RECIPE), false)
    setTimeout(() => { held = false }, 2500)
    await done
    expect(useBlueprints.getState().toys).toHaveLength(1)
  }, 15_000)
})

describe('a prize is stored the moment it is won', () => {
  /** What a page opened now would find waiting, read from the device itself. */
  const onDevice = async () => { const d = await openBlueprintDb(); try { return await readToys(d, A) } finally { d.close() } }
  /** What a page opened now would float of returns whose smash never answered. */
  const wouldFloat = async () => { const d = await openTerrainDb(); try { return (await floatOldReturns(d, A, Date.now() + 3_600_000, Date.now(), new Set())).drops } finally { d.close() } }

  for (const tier of [0, 3] as const) it.each([0, 200, 700, 1200, 2000])(`Salvage ${tier}, the page gone %i ms after the impact: the prize is on the device, once, and nothing comes back beside it`, async (ms) => {
    fitted(tier)
    const cells = build(QUARRY_CHARGE_RECIPE)
    let ended = false
    const done = strike(cells[0], false).then(() => { ended = true })
    if (ms) await new Promise((r) => setTimeout(r, ms))
    // At 0 it is there as soon as its write lands, a moment after the blocks'; later it has long been.
    if (ms) expect(await onDevice()).toHaveLength(1)
    else await vi.waitFor(async () => expect(await onDevice()).toHaveLength(1), { timeout: 400, interval: 5 })
    const [row] = await onDevice()
    expect([row.owner, row.prize]).toEqual([A, { type: 'tool', tool: 'quarry-charge', count: 7 }])
    // Its blocks are gone, and no share of them would float for a page opened now: never the prize and the blocks both.
    for (const c of cells) expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(EMPTY)
    await vi.waitFor(async () => expect(await wouldFloat()).toEqual([]), { timeout: 400, interval: 5 })
    // Until the effect has ended it is not shown and cannot be taken.
    if (!ended) expect(useBlueprints.getState().toys).toEqual([])
    if (ms <= 200) {
      expect(ended).toBe(false)
      expect(await takeToy(row.rowKey)).toBe(false)
      expect(T().inventory.charges).toBeUndefined()
    }
    // The page lived: shown now, the same row and still the only one; taken once, it gives its seven and is gone.
    await done
    expect(useBlueprints.getState().toys.map((t) => t.rowKey)).toEqual([row.rowKey])
    expect((await onDevice()).map((t) => t.rowKey)).toEqual([row.rowKey])
    expect(drops()).toEqual([])
    expect(await takeToy(row.rowKey)).toBe(true)
    expect(T().inventory.charges).toBe(7)
    await vi.waitFor(async () => expect(await onDevice()).toEqual([]), { timeout: 10_000 })
    expect(await wouldFloat()).toEqual([])
  }, 20_000)
})

describe('making one and putting it on', () => {
  it('any smash of the right build makes it, its prize taken once is one in the bag, and it fits the Compiler', async () => {
    T().gainCompiler()
    await strike(build(SALVAGE_1_RECIPE)[0], false)
    const toy = useBlueprints.getState().toys[0]
    expect(toy?.prize).toEqual({ type: 'tool', tool: 'salvage', tier: 1 })
    expect(await takeToy(toy.rowKey)).toBe(true)
    expect(salvageState(T().inventory.salvage).unused[1]).toBe(1)
    // The same prize again (another tab's copy of it): still one.
    T().gainSalvage(1, toy.rowKey)
    expect(salvageState(T().inventory.salvage).unused[1]).toBe(1)
    expect(T().fitSalvage('pod')).toBeNull()
    expect(T().fitSalvage('compiler')).toBe(1)
    expect(T().fitSalvage('compiler')).toBeNull()
    expect(Object.keys(inventoryRecordFor(A).tools).sort()).toEqual(['compiler', madeName(1, toy.rowKey), fitName(1, 'compiler')].sort())
  }, 15_000)

  it('Salvage II compiles into II, not I: each tier is a whole build', async () => {
    T().gainCompiler()
    await strike(build(SALVAGE_2_RECIPE)[0], false)
    expect(useBlueprints.getState().toys.map((t) => t.prize)).toEqual([{ type: 'tool', tool: 'salvage', tier: 2 }])
  }, 15_000)
})

describe('the preview\'s ?salvage=', () => {
  it('puts the tier on for the visit, makes nothing, and what it brings back counts toward nothing; production ignores it', async () => {
    vi.stubGlobal('location', { search: '?salvage=2', hostname: 'x' })
    T().gainCompiler()
    expect(salvageTierNow('compiler')).toBe(0)
    host.preview = true
    expect(salvageTierNow('compiler')).toBe(2)
    await strike(ground(), false)
    expect(drops().length).toBeGreaterThan(0)
    useQuarry.getState().collectDrops(drops())
    await vi.waitFor(() => expect(Object.keys(T().inventory.counts).length).toBeGreaterThan(0), 10_000)
    expect(T().inventory.salvage).toBeUndefined()
    expect(salvageProgress(inventoryRecordFor(A))).toEqual({ cells: 0, rooms: 0 })
  }, 15_000)
})
