/**
 * quarryPlus.test.ts - Quarry Charge+ in play (owner, 2026-12-24): placed as a Quarry Charge is, from a count of its own;
 * its blast of 15 by 15 by 15 centred on it, the same after a reload; and its blocks, each of them
 * in the ground, floating or in the bag whenever the page stops.
 */

import 'fake-indexeddb/auto'
import { IDBObjectStore as Store } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })), publish: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { NO_CHARGES_PLUS, setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { useQuarry } from '../useQuarry'
import { miningRecordFor, setMiningDeps } from '../miningStats'
import { totalsOf } from '../../lib/miningRecord'
import { META, QUARRY_ID, QUARRY_PLUS_ID, openTerrainDb, readCharges, readDrops } from '../../lib/terrain/terrainDb'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY } from '../../lib/terrain/blocks'
import { DROPS_MOST, blastCells, boxOf, dropBlocks, tidyDrops, tidyKeptCharges, type Drop } from '../../lib/terrain/quarry'
import { takeToy } from '../../lib/blueprint/smashRun'
import { useBlueprints } from '../useBlueprints'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
let run = 0
let A = ''
const T = () => useTerrain.getState()
const Q = () => useQuarry.getState()
const s = () => terrainSession!
type Cell = [number, number, number]

/** The page, opened again on the same storage. */
async function open(): Promise<void> {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  useQuarry.setState({ charges: [], drops: [], landing: [], owner: '', version: 0, tally: { placed: 0, quarried: 0 } })
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!s().world.slotByKey(key)?.surveyed) await T().survey(key)
  await vi.waitFor(() => expect(s().world.slotByKey(key)?.blocks).toBeTruthy(), { timeout: 10_000 })
}
/** Stored: nothing waits for storage any more. */
const settled = () => vi.waitFor(() => expect([...s().pending.values()].flat().some((p) => p.state)).toBe(false), { timeout: 20_000 })
const inChunk = (c: readonly number[]): boolean => c.every((v) => v >= 0 && v < 32)
const solid = (cells: readonly Cell[]): number => cells.filter((c) => s().world.blockCs(...c) !== EMPTY).length
const floating = (l: readonly Drop[]): number => l.reduce((n, d) => n + dropBlocks(d), 0)
async function storedDrops(): Promise<Drop[]> {
  const db = await openTerrainDb()
  try { return tidyDrops(await readDrops(db, A), Date.now()) } finally { db.close() }
}

beforeEach(async () => {
  run++
  A = run.toString(16).padStart(64, 'a')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
  const mem = new Map<string, string>()
  setMiningDeps({ self: () => A, tutorial: () => false, storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v) }, removeItem: (k) => { mem.delete(k) } } })
  await open()
})
afterEach(() => { vi.restoreAllMocks(); setMiningDeps(null) })

/** One placed in the ground near you and set off; its box, and how many blocks it took. */
const CENTRE: Cell = [14, 10, 14]
async function blast(): Promise<{ box: Cell[]; took: number }> {
  expect(Q().arm(CENTRE, undefined, 'plus')).toBe(true)
  const c = Q().charges[0], box = blastCells(CENTRE, boxOf(c)), took = solid(box.filter(inChunk))
  await Q().detonate(c.id)
  return { box, took }
}

describe('placing it', () => {
  it('a compile\'s seven, on the bar beside the charges; one placed takes one of them, and counts as a charge placed', async () => {
    const toy = { rowKey: `${A}/p/1`, owner: A, prize: { type: 'tool' as const, tool: 'quarry-charge-plus' as const, count: 7 }, name: 'Quarry Charge+', maker: 'game', lookup: 'p', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 0 }
    T().gainCharges(3)
    useBlueprints.setState({ toys: [toy] })
    expect(await takeToy(toy.rowKey)).toBe(true)
    expect([T().inventory.chargesPlus, T().inventory.charges]).toEqual([7, 3])
    const bar = T().inventory.hotbar
    expect([bar.filter((id) => id === QUARRY_ID).length, bar.filter((id) => id === QUARRY_PLUS_ID).length]).toEqual([1, 1])
    T().selectSlot(bar.indexOf(QUARRY_PLUS_ID))
    let y = 30
    while (s().world.blockCs(6, y, 6) === EMPTY || s().world.blockCs(6, y + 1, 6) !== EMPTY) y--
    expect(T().place({ cell: [6, y, 6], normal: [0, 1, 0], distance: 2 })).toBe(true)
    expect(Q().charges.map((c) => c.kind)).toEqual(['plus'])
    expect([T().inventory.chargesPlus, T().inventory.charges]).toEqual([6, 3])
    expect(totalsOf(miningRecordFor(A)).c.charges).toBe(1)
    T().gainChargesPlus(-1)
    useTerrain.setState({ inventory: { ...T().inventory, chargesPlus: 0 } })
    expect(T().place({ cell: [8, y, 8], normal: [0, 1, 0], distance: 2 })).toBe(false)
    expect(T().message).toBe(NO_CHARGES_PLUS)
  })
})

describe('the blast', () => {
  it('takes its whole box in the chunk you can build in, and nothing beside it', async () => {
    const all: Cell[] = []
    for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) all.push([x, y, z])
    const before = new Map(all.map((c) => [String(c), s().world.blockCs(...c)]))
    const { box, took } = await blast()
    expect(box).toHaveLength(3375)
    // Centred on the charge: seven cells on each side of its own on every axis.
    for (const a of [0, 1, 2]) expect([Math.min(...box.map((c) => c[a])), Math.max(...box.map((c) => c[a]))]).toEqual([CENTRE[a] - 7, CENTRE[a] + 7])
    expect(took).toBeGreaterThan(DROPS_MOST)
    const inBox = new Set(box.map(String))
    for (const c of all) expect(s().world.blockCs(...c), String(c)).toBe(inBox.has(String(c)) ? EMPTY : before.get(String(c)))
    expect(Q().tally.quarried).toBe(took)
  })

  it('every block floats, a few to a drop, and is stored with the holes', async () => {
    const { took } = await blast()
    expect(floating(Q().drops)).toBe(took)
    expect(Q().drops.length).toBeLessThanOrEqual(DROPS_MOST)
    await settled()
    const kept = await storedDrops()
    expect(floating(kept)).toBe(took)
    expect(new Set(kept.map((d) => d.key))).toEqual(new Set(Q().drops.map((d) => d.key)))
  })

  it('a page closed as it burns: the next one has it with the same box, wherever you stand', async () => {
    expect(Q().arm(CENTRE, undefined, 'plus')).toBe(true)
    const { key } = Q().charges[0], stood = { ...HEAD }
    const db = await openTerrainDb()
    await vi.waitFor(async () => expect(tidyKeptCharges(await readCharges(db, A), Date.now())).toHaveLength(1))
    db.close()
    // The other side of it.
    useCyberspace.setState({ position: { x: stood.x - 8n, y: stood.y, z: stood.z - 8n }, cursor: { x: stood.x - 8n, y: stood.y, z: stood.z - 8n } })
    await open()
    await vi.waitFor(() => expect(Q().charges.map((c) => [c.key, c.kind])).toEqual([[key, 'plus']]))
    await Q().detonate(Q().charges[0].id)
    expect(solid(blastCells(CENTRE, boxOf({ kind: 'plus' })).filter(inChunk))).toBe(0)
  })
})

describe('no block is lost, whenever the page stops', () => {
  it('the write of the holes refused: no drop is stored either, and the ground stands when the page opens again', async () => {
    await settled()
    const put = Store.prototype.put
    vi.spyOn(Store.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === META && String((args[0] as { key?: string }).key).includes('|drop|')) throw new DOMException('disk full', 'QuotaExceededError')
      return put.apply(this as never, args as never) as never
    })
    const { box, took } = await blast()
    await new Promise((r) => setTimeout(r, 200))
    expect(await storedDrops()).toEqual([])
    s().db = null
    vi.restoreAllMocks()
    await open()
    expect(solid(box.filter(inChunk))).toBe(took)
    expect(Q().drops).toEqual([])
  })

  it('refused, then taken: what was picked up meanwhile is in the bag once and floats nowhere', async () => {
    await settled()
    let full = true
    const put = Store.prototype.put
    vi.spyOn(Store.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (full && this.name === META && String((args[0] as { key?: string }).key).includes('|drop|')) throw new DOMException('disk full', 'QuotaExceededError')
      return put.apply(this as never, args as never) as never
    })
    const { took } = await blast()
    await new Promise((r) => setTimeout(r, 50))
    const held = (): number => Object.values(T().inventory.counts).reduce((a, b) => a + b, 0)
    const had = held(), some = Q().drops.slice(0, 40), n = floating(some)
    Q().collectDrops(some)
    await vi.waitFor(() => expect(held()).toBe(had + n))
    full = false
    await settled()
    // Stored with the holes, and let go by the pickup's next try.
    await vi.waitFor(async () => expect(floating(await storedDrops())).toBe(took - n), { timeout: 10_000 })
    expect(floating(Q().drops)).toBe(took - n)
    expect(held()).toBe(had + n)
  }, 30_000)

  it('picked up at once, before storage has the holes: carried once', async () => {
    const { took } = await blast()
    const held = (): number => Object.values(T().inventory.counts).reduce((a, b) => a + b, 0), had = held()
    Q().collectDrops([...Q().drops])
    await vi.waitFor(() => expect(held()).toBe(had + took), { timeout: 10_000 })
    await settled()
    expect(await storedDrops()).toEqual([])
  }, 30_000)

  /** The page gone at this moment, nothing said: what its storage was already asked still happens, nothing after. */
  const gone = async (): Promise<void> => { s().db = null; setTerrainSession(null); useTerrain.setState({ active: false }); await open() }
  const carried = (): number => Object.values(T().inventory.counts).reduce((a, b) => a + b, 0)

  it('floating, and the page closed: every one of them floats when it opens again, for the same time', async () => {
    const { took } = await blast()
    await settled()
    const was = new Map(Q().drops.map((d) => [d.key, [dropBlocks(d), d.expires]]))
    await gone()
    await vi.waitFor(() => expect(floating(Q().drops)).toBe(took))
    expect(new Map(Q().drops.map((d) => [d.key, [dropBlocks(d), d.expires]]))).toEqual(was)
  })

  it.each([0, 1, 2, 5])('walked through and collected in parts, the page closed %i ms after a part: all of them carried, each once', async (ms) => {
    const { took } = await blast()
    await settled()
    const had = carried()
    for (let part = 0; Q().drops.length && part < 40; part++) {
      Q().collectDrops(Q().drops.slice(0, 40))
      if (part % 3 !== 1) { await vi.waitFor(() => expect(carried() + floating(Q().drops)).toBe(had + took)); continue }
      if (ms) await new Promise((r) => setTimeout(r, ms))
      await gone()
      await vi.waitFor(() => expect(carried() + floating(Q().drops)).toBe(had + took))
    }
    expect([Q().drops.length, carried()]).toEqual([0, had + took])
    await gone()
    expect([Q().drops.length, carried()]).toEqual([0, had + took])
  }, 60_000)
})
