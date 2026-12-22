/**
 * quarryCharge.test.ts - the Quarry Charge in play (DECK-0010 §8.6; owner,
 * 2026-11-27): the stack (no cap, +7 a compile, -1 a placing, kept at 0 and
 * disabled), placing it like a block, its fuse, the blast of exactly 7 by 7
 * by 7 cells centred on it in your own layer as mining would, and the drops:
 * one per block taken, collected by walking into them, gone at ten minutes,
 * kept across a reload with the time they had left, and never published.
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
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async (events: unknown[]) => { relay.published.push(...events); return { ok: true } }),
  publish: vi.fn(async (e: unknown) => { relay.published.push(e); return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { NO_CHARGES, setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../useTerrain'
import { BLAST_WAIT_MAX_MS, BLAST_WAIT_MS, FIZZLED, FIZZLED_FAR, FIZZLED_STALE, FIZZLED_UNLOADED, sweepStaleCharges, useQuarry } from '../useQuarry'
import { quarryHooks } from '../quarryHooks'
import { META, QUARRY_ID, addDrops, dropRowKey, carryDrops, emptyInventory, isQuarry, openTerrainDb, addCharge, placeable, readCharges, readDrops, takeCharge, tidyInventory, withCharges, withCompiler, withoutCompiler } from '../../lib/terrain/terrainDb'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY, kindId } from '../../lib/terrain/blocks'
import { BLAST_SIDE, DROP_LIFE_MS, FUSE_MS, KEPT_STALE_MS, RESTORE_GRACE_MS, blastCells, cellKey, makeDrop, tidyDrops, tidyKeptCharges } from '../../lib/terrain/quarry'
import { takeToy } from '../../lib/blueprint/smashRun'
import { MISSILE_BATTERY_MARK, craftMarks } from '../craftMarks'
import { MISSILE_BATTERY_COUNT, MISSILE_COUNT } from '../../lib/swarm/swarmRules'
import { useBlueprints } from '../useBlueprints'
import type { Position } from '../../lib/space'
import type { RayHit } from '../../lib/terrain/raycast'

let run = 0
let A = ''
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const Q = () => useQuarry.getState()
const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

function as(pubkey: string, at: Position = HEAD): void {
  useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
}

function reload(): void {
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  useCyberspace.setState({ walking: false })
}

async function openSurveyed(): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  await settle()
}

/** The highest solid cell in a column of the chunk you stand in (cs offsets), and the open cell over it. */
function groundAt(x: number, z: number): [number, number, number] {
  const s = terrainSession!
  for (let y = 30; y >= 4; y--) if (s.world.blockCs(x, y, z) !== EMPTY && s.world.blockCs(x, y + 1, z) === EMPTY) return [x, y, z]
  throw new Error('no ground here')
}

/** Every cell's block in a box round `c` of half-side `h`. */
function snapshot(c: readonly number[], h: number): Map<string, number> {
  const s = terrainSession!
  const m = new Map<string, number>()
  for (let dy = -h; dy <= h; dy++) for (let dz = -h; dz <= h; dz++) for (let dx = -h; dx <= h; dx++) m.set(`${c[0] + dx},${c[1] + dy},${c[2] + dz}`, s.world.blockCs(c[0] + dx, c[1] + dy, c[2] + dz))
  return m
}

const pendingOps = (): number => [...terrainSession!.pending.values()].reduce((n, l) => n + l.length, 0)

beforeEach(async () => {
  if (T().active) await T().exit()
  reload()
  run++
  A = run.toString(16).padStart(64, 'c')
  useWalk.setState({ gravity: false })
  useQuarry.setState({ charges: [], drops: [], owner: '', version: 0, tally: { placed: 0, quarried: 0 } })
  relay.published.length = 0
  as(A)
})

afterEach(() => { vi.useRealTimers() })

describe('the stack (DECK-0010 §8.6)', () => {
  it('joins the bar after the Compiler; each compile adds 7, with no cap', () => {
    let inv = withCompiler({ counts: { 5: 2 }, hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 }, 'made')
    expect(inv.hotbar[0]).not.toBe(QUARRY_ID)
    inv = withCharges(inv, 7)
    expect(inv.hotbar.slice(0, 3)).toEqual([1000, QUARRY_ID, 5])
    // The chosen block stays chosen as the slots shift.
    expect(inv.hotbar[inv.slot]).toBe(5)
    for (let i = 0; i < 300; i++) inv = withCharges(inv, (inv.charges ?? 0) + 7)
    expect(inv.charges).toBe(7 * 301)
    expect(inv.hotbar.filter(isQuarry)).toHaveLength(1)
  })

  it('at 0 it stays in the bar, shown and kept, but nothing can be placed from it', () => {
    const inv = withCharges(withCompiler(emptyInventory(), 'made'), 0)
    expect(inv.charges).toBe(0)
    expect(inv.hotbar[1]).toBe(QUARRY_ID)
    expect(placeable({ ...inv, slot: 1 })).toBeNull()
    expect(placeable({ ...withCharges(inv, 1), slot: 1 })).toBe(QUARRY_ID)
  })

  it('is kept on the device as it was: through tidy, a granted Compiler switched off and back', () => {
    const inv = withCharges(withCompiler({ counts: { 5: 2, 40: 1 }, hotbar: [5, 40, 0, 0, 0, 0, 0, 0, 0], slot: 1 }, 'granted'), 14)
    expect(tidyInventory(JSON.parse(JSON.stringify(inv)))).toEqual(inv)
    const off = withoutCompiler(inv)
    expect(off.charges).toBe(14)
    expect(off.hotbar[0]).toBe(QUARRY_ID)
    expect(withCompiler(off, 'granted').hotbar.slice(0, 2)).toEqual([1000, QUARRY_ID])
    // Zero is a count too; a stored bad count is none at all.
    expect(tidyInventory({ ...inv, charges: 0 }).charges).toBe(0)
    expect(tidyInventory({ ...inv, charges: -1 }).charges).toBeUndefined()
    expect(tidyInventory({ ...inv, charges: -1 }).hotbar).not.toContain(QUARRY_ID)
  })

  it('a compile\'s toy, taken, adds seven (and again seven)', async () => {
    await openSurveyed()
    const toy = (i: number) => ({ rowKey: `${A}/q/${i}`, owner: A, prize: { type: 'tool' as const, tool: 'quarry-charge' as const, count: 7 }, name: 'Quarry Charges', maker: 'game', lookup: 'q', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 0 })
    useBlueprints.setState({ toys: [toy(1), toy(2)] })
    expect(await takeToy(`${A}/q/1`)).toBe(true)
    expect(T().inventory.charges).toBe(7)
    expect(await takeToy(`${A}/q/2`)).toBe(true)
    expect(T().inventory.charges).toBe(14)
    expect(T().inventory.hotbar.filter(isQuarry)).toHaveLength(1)
  })

  it('the Missile Battery\'s 400 are missiles, and the battery itself is marked for the ladder; a Missile\'s are not', async () => {
    await openSurveyed()
    const toy = (i: number, count: number) => ({ rowKey: `${A}/m/${i}`, owner: A, prize: { type: 'tool' as const, tool: 'missile' as const, count }, name: 'Missiles', maker: 'game', lookup: 'm', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 0 })
    useBlueprints.setState({ toys: [toy(1, MISSILE_COUNT), toy(2, MISSILE_BATTERY_COUNT)] })
    expect(await takeToy(`${A}/m/1`)).toBe(true)
    expect(craftMarks(A)[MISSILE_BATTERY_MARK]).toBeUndefined()
    expect(await takeToy(`${A}/m/2`)).toBe(true)
    expect(T().inventory.missiles).toBe(MISSILE_COUNT + MISSILE_BATTERY_COUNT)
    expect(craftMarks(A)[MISSILE_BATTERY_MARK]).toBeGreaterThan(0)
  })
})

describe('placing, the fuse and the blast', () => {
  it('placing arms one on the face and subtracts 1; at 0 it is refused in words and nothing arms', async () => {
    await openSurveyed()
    T().gainCharges(1)
    T().selectSlot(T().inventory.hotbar.findIndex(isQuarry))
    const g = groundAt(6, 6)
    const hit: RayHit = { cell: g, normal: [0, 1, 0], distance: 2 }
    const before = pendingOps()
    expect(T().place(hit)).toBe(true)
    expect(T().inventory.charges).toBe(0)
    expect(Q().charges).toHaveLength(1)
    // A charge is not a block: placing it writes nothing until its blast.
    expect(pendingOps()).toBe(before)
    expect(terrainSession!.world.blockCs(g[0], g[1] + 1, g[2])).toBe(EMPTY)
    expect(T().place(hit)).toBe(false)
    expect(T().message).toBe(NO_CHARGES)
    expect(Q().charges).toHaveLength(1)
    expect(T().inventory.hotbar.findIndex(isQuarry)).toBeGreaterThanOrEqual(0)
    await Q().detonate(Q().charges[0].id)
  })

  it('in open air at the ghost, as a block would go', async () => {
    await openSurveyed()
    T().gainCharges(2)
    T().selectSlot(T().inventory.hotbar.findIndex(isQuarry))
    const g = groundAt(8, 24)
    const cell: [number, number, number] = [g[0], g[1] + 3, g[2]]
    expect(T().place(null, { cell, eye: [16, 17, 16] })).toBe(true)
    expect(Q().charges).toHaveLength(1)
    // One charge to a cell.
    expect(T().place(null, { cell, eye: [16, 17, 16] })).toBe(false)
    expect(T().inventory.charges).toBe(1)
    await Q().detonate(Q().charges[0].id)
  })

  it('burns FUSE_MS (10 seconds), then blasts', async () => {
    await openSurveyed()
    const g = groundAt(6, 6)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    vi.advanceTimersByTime(FUSE_MS - 1)
    expect(Q().charges).toHaveLength(1)
    expect(terrainSession!.world.blockCs(...g)).not.toBe(EMPTY)
    await vi.advanceTimersByTimeAsync(1)
    await vi.waitFor(() => expect(Q().charges).toHaveLength(0))
    expect(terrainSession!.world.blockCs(...g)).toBe(EMPTY)
    expect(FUSE_MS).toBe(10_000)
  })

  it('leaving TERRAIN while it burns: it still blasts at the fuse\'s end, in your layer, with its drops (ruled 2026-11-28: unchanged)', async () => {
    await openSurveyed()
    const g = groundAt(6, 6)
    const s = terrainSession!
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    const left = T().exit()
    await vi.advanceTimersByTimeAsync(500)
    await left
    expect(T().active).toBe(false)
    expect(Q().charges).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(FUSE_MS - 1500 - 1)
    expect(Q().charges).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await vi.waitFor(() => expect(Q().charges).toHaveLength(0))
    // Blasted, not fizzled: the field it was placed in is cleared round it, and it left drops to collect.
    expect(T().message).not.toBe(FIZZLED)
    expect(s.world.blockCs(...g)).toBe(EMPTY)
    expect(Q().drops.length).toBeGreaterThan(0)
  })

  it('clears exactly the 7 by 7 by 7 cells centred on the charge, as mining would, in your own layer; the rest stands', async () => {
    await openSurveyed()
    const s = terrainSession!
    const g = groundAt(6, 6)
    const c: [number, number, number] = [g[0], g[1] - 1, g[2]]
    const before = snapshot(c, 4)
    const inBox = (k: string): boolean => k.split(',').map(Number).every((v, a) => Math.abs(v - c[a]) <= 3)
    const solidInBox = [...before].filter(([k, id]) => inBox(k) && id !== EMPTY).length
    expect(solidInBox).toBeGreaterThan(20)
    const ops = pendingOps()
    expect(blastCells(c)).toHaveLength(BLAST_SIDE ** 3)
    expect(new Set(blastCells(c).map((x) => x.join(','))).size).toBe(343)
    Q().arm(c)
    await Q().detonate(Q().charges[0].id)
    const after = snapshot(c, 4)
    for (const [k, id] of before) {
      if (inBox(k)) expect(after.get(k), k).toBe(EMPTY)
      else expect(after.get(k), k).toBe(id)
    }
    // One change in your layer for each block taken, as mining writes them: in the log, or past FOLD_AT folded into the chunk's layer.
    const grew = pendingOps() - ops
    expect(grew === solidInBox || (grew < solidInBox && s.layers.has(s.world.slotAtCs(...c)!.key))).toBe(true)
    for (const [k, id] of before) if (inBox(k) && id !== EMPTY) {
      const [x, y, z] = k.split(',').map(Number)
      const at = s.world.locate(x, y, z)
      expect(at.slot!.own![at.cell]).toBe(EMPTY)
    }
    expect(Q().tally).toEqual({ placed: 1, quarried: solidInBox })
  })

  it('leaves cells out of reach and chunks you cannot build in as they are', async () => {
    await openSurveyed()
    const s = terrainSession!
    // The head at (16, 16, 16) of its chunk; the chunk at -x is unsurveyed by you and its cells near the edge stay.
    const west = s.world.slotAt(-1, 0, 0)!
    expect(west.own ?? null).toBeNull()
    const taken = T().blast([[-2, 10, 10], [-1, 10, 10]])
    expect(taken).toEqual([])
  })

  it('a charge whose identity is gone by its blast fizzles, and clears nothing', async () => {
    await openSurveyed()
    const g = groundAt(6, 6)
    Q().arm([g[0], g[1] + 1, g[2]])
    const charge = Q().charges[0]
    useQuarry.setState({ charges: [{ ...charge, owner: 'f'.repeat(64) }] })
    await Q().detonate(charge.id)
    expect(T().message).toBe(FIZZLED)
    expect(terrainSession!.world.blockCs(...g)).not.toBe(EMPTY)
  })
})

describe('wherever you are at the fuse\'s end (owner, 2026-12-03: "the quarry charge fails to detonate if it reaches zero and you are too far away from it")', () => {
  /** You, `dx` gibsons along x from where you started (the walk's gibson and the head together, as WALK moves them). */
  function walkTo(dx: number): void {
    const at = { x: HEAD.x + BigInt(dx), y: HEAD.y, z: HEAD.z }
    useCyberspace.setState({ position: { ...at }, cursor: { ...at } })
  }

  for (const live of [false, true]) {
    it(`${live ? 'LIVE' : 'LOCAL'}: armed, then 40 gibsons away (out of reach, its chunk still drawn): it blasts at zero, with its drops`, async () => {
      useCyberspace.setState({ live })
      await openSurveyed()
      const s = terrainSession!
      const g = groundAt(6, 6)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
      const ops = pendingOps()
      walkTo(40)
      await vi.advanceTimersByTimeAsync(FUSE_MS + 10)
      await vi.waitFor(() => expect(Q().charges).toHaveLength(0))
      expect(T().message).not.toBe(FIZZLED)
      expect(s.world.blockCs(...g)).toBe(EMPTY)
      expect(Q().drops.length).toBeGreaterThan(0)
      // Written in your layer as mining's are (and shared from there while LIVE, as every edit is).
      expect(pendingOps() > ops || s.layers.has(s.world.slotAtCs(...g)!.key)).toBe(true)
    })
  }

  it('armed, then 200 gibsons away (past every chunk drawn round you): its chunk stays loaded, and it blasts at zero', async () => {
    await openSurveyed()
    const s = terrainSession!
    const g = groundAt(6, 6)
    const key = s.world.slotAtCs(...g)!.key
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    walkTo(200)
    await vi.advanceTimersByTimeAsync(1000)
    await syncTerrain()
    expect(s.world.slotByKey(key)?.blocks).toBeTruthy()
    await vi.advanceTimersByTimeAsync(FUSE_MS)
    await vi.waitFor(() => expect(Q().charges).toHaveLength(0))
    expect(T().message).not.toBe(FIZZLED)
    expect(s.world.blockCs(...g)).toBe(EMPTY)
    expect(Q().drops.length).toBeGreaterThan(0)
  })

  it('a chunk it reaches still loading at zero: it waits for it, never vanishing, then blasts', async () => {
    await openSurveyed()
    const s = terrainSession!
    const g = groundAt(6, 6)
    const key = s.world.slotAtCs(...g)!.key
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    s.building.add(key)
    await vi.advanceTimersByTimeAsync(FUSE_MS + 10)
    expect(Q().charges).toHaveLength(1)
    expect(s.world.blockCs(...g)).not.toBe(EMPTY)
    s.building.delete(key)
    await vi.advanceTimersByTimeAsync(BLAST_WAIT_MS + 10)
    await vi.waitFor(() => expect(Q().charges).toHaveLength(0))
    expect(s.world.blockCs(...g)).toBe(EMPTY)
  })

  it('a reload mid-fuse: it burns on with the time it had left, and blasts once', async () => {
    await openSurveyed()
    const g = groundAt(6, 6)
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    const c = Q().charges[0]
    // 9.6 seconds of its fuse gone by (its row says when it was armed), then the page goes: nothing in memory survives.
    const db = await openTerrainDb()
    await vi.waitFor(async () => expect(tidyKeptCharges(await readCharges(db, A), Date.now()).map((k) => k.key)).toEqual([c.key]))
    const row = tidyKeptCharges(await readCharges(db, A), Date.now())[0]
    await addCharge(db, A, { ...row, armedWall: Date.now() - (FUSE_MS - 400) })
    useQuarry.setState({ charges: [] })
    if (T().active) await T().exit()
    reload()
    await openSurveyed()
    // Lit again, the same charge, with about 0.4 seconds left on its countdown.
    await vi.waitFor(() => expect(Q().charges.map((k) => k.key)).toEqual([c.key]))
    const back = Q().charges[0]
    expect(back.id).not.toBe(c.id)
    expect(performance.now() - back.armedAt).toBeGreaterThan(FUSE_MS - 1000)
    const s = terrainSession!
    expect(s.world.blockCs(...g)).not.toBe(EMPTY)
    // Its blast at the fuse's end, after the grace for the tab that armed it.
    await vi.waitFor(() => expect(Q().charges).toHaveLength(0), { timeout: 400 + RESTORE_GRACE_MS + 2000 })
    expect(T().message).not.toBe(FIZZLED)
    expect(s.world.blockCs(...g)).toBe(EMPTY)
    expect(Q().drops.length).toBeGreaterThan(0)
    // Its row is gone: another reload finds nothing to blast again.
    expect(tidyKeptCharges(await readCharges(db, A), Date.now())).toEqual([])
    db.close()
  }, 10_000)

  it('two tabs holding one charge: the one that takes its row blasts it, the other lets it go quietly', async () => {
    await openSurveyed()
    const s = terrainSession!
    const g = groundAt(6, 6)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    const key = Q().charges[0].key
    await vi.advanceTimersByTimeAsync(2000)
    // The other tab (reloaded mid-fuse, so holding it too) blasted it first: its row is taken.
    const db = await openTerrainDb()
    expect(await takeCharge(db, A, key)).toBe(true)
    db.close()
    await vi.advanceTimersByTimeAsync(FUSE_MS)
    await vi.waitFor(() => expect(Q().charges).toHaveLength(0))
    expect(T().message).not.toBe(FIZZLED)
    expect(s.world.blockCs(...g)).not.toBe(EMPTY)
    expect(Q().drops).toEqual([])
  })
})

describe('review of #1104', () => {
  /** The charge row a tab keeps for a charge on the ground at (6, 6) of your chunk, armed `ago` ms before now. */
  async function keptAt(ago: number, key: string, plane = 0): Promise<{ g: [number, number, number]; row: Parameters<typeof addCharge>[2] }> {
    await openSurveyed()
    const s = terrainSession!
    const g = groundAt(6, 6)
    const o = s.world.origin
    const row = {
      key, x: (o.x + BigInt(g[0])).toString(), y: (o.y + BigInt(g[1] + 1)).toString(), z: (o.z + BigInt(g[2])).toString(), plane,
      armedWall: Date.now() - ago, from: { x: HEAD.x.toString(), y: HEAD.y.toString(), z: HEAD.z.toString() },
    }
    if (T().active) await T().exit()
    reload()
    const db = await openTerrainDb()
    await addCharge(db, A, row)
    db.close()
    // The ground under it: what its blast would take.
    return { g, row }
  }
  const keptKeys = async (): Promise<string[]> => {
    const db = await openTerrainDb()
    const out = tidyKeptCharges(await readCharges(db, A), Date.now()).map((k) => k.key)
    db.close()
    return out
  }

  it('a field\'s load deletes every drop row that does not survive the tidy (evaporated or malformed), and never copies an evaporated one into a row', async () => {
    const db = await openTerrainDb()
    const now = Date.now()
    const far = (i: number) => [HEAD.x + 300n + BigInt(i), HEAD.y + 300n, HEAD.z + 300n] as const
    const live = [0, 1].map((i) => makeDrop(...far(i), 0, 5, now))
    const old = [2, 3].map((i) => makeDrop(...far(i), 0, 5, now - DROP_LIFE_MS - 5000))
    await addDrops(db, A, [...live, ...old])
    const legacyLive = makeDrop(...far(4), 0, 7, now)
    const legacyOld = makeDrop(...far(5), 0, 7, now - DROP_LIFE_MS - 5000)
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META, 'readwrite')
      tx.objectStore(META).put({ key: `${A}|drop|junk`, value: { nothing: true } })
      tx.objectStore(META).put({ key: `${A}|drops`, value: [legacyLive, legacyOld] })
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error)
    })
    await openSurveyed()
    await vi.waitFor(() => expect(Q().drops).toHaveLength(3), { timeout: 3000 })
    await settle(60)
    const keys = await new Promise<string[]>((resolve) => {
      const r = db.transaction(META, 'readonly').objectStore(META).getAllKeys(IDBKeyRange.bound(`${A}|drop`, `${A}|drop\uffff`))
      r.onsuccess = () => resolve(r.result as string[])
    })
    expect(keys.sort()).toEqual([...live, legacyLive].map((d) => dropRowKey(A, d)).sort())
    db.close()
  })

  it('a charge too far from the field to be a number exactly fizzles with a word, and never blasts', async () => {
    await openSurveyed()
    const s = terrainSession!
    const g = groundAt(6, 6)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    const ops = pendingOps()
    // A jump of 2^60 gibsons: the field round you now and the charge are that far apart.
    const c = Q().charges[0]
    useQuarry.setState({ charges: [{ ...c, x: c.x + (1n << 60n) }] })
    await syncTerrain()
    await vi.advanceTimersByTimeAsync(FUSE_MS + 10)
    await vi.waitFor(() => expect(Q().charges).toHaveLength(0))
    expect(T().message).toBe(FIZZLED_FAR)
    expect(s.world.blockCs(...g)).not.toBe(EMPTY)
    expect(pendingOps()).toBe(ops)
    expect(Q().drops).toEqual([])
  })

  it('a charge only read back in this tab, fizzled here (an identity switch), leaves its stored copy for the tab that armed it', async () => {
    await keptAt(2000, 'armed-in-another-tab')
    await openSurveyed()
    await vi.waitFor(() => expect(Q().charges.map((c) => c.key)).toEqual(['armed-in-another-tab']))
    as('b'.repeat(64))
    expect(Q().charges).toEqual([])
    expect(T().message).toBe(FIZZLED)
    await settle(60)
    expect(await keptKeys()).toContain('armed-in-another-tab')
    // This tab is done with it, though: back as you, a field read again never lights it here (follow-up of #1104).
    as(A)
    if (T().active) await T().exit()
    reload()
    await openSurveyed()
    await settle(150)
    expect(Q().charges).toEqual([])
    expect(await keptKeys()).toContain('armed-in-another-tab')
    // One armed here goes with its stored copy.
    const g = groundAt(8, 8)
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    const mine = Q().charges[0].key
    await vi.waitFor(async () => expect(await keptKeys()).toContain(mine))
    as('b'.repeat(64))
    await vi.waitFor(async () => expect(await keptKeys()).not.toContain(mine))
  }, 10_000)

  it(`a chunk that never loads: it waits ${BLAST_WAIT_MAX_MS / 1000} seconds at most, then fizzles with a word and lets its chunks go`, async () => {
    await openSurveyed()
    const s = terrainSession!
    const g = groundAt(6, 6)
    const key = s.world.slotAtCs(...g)!.key
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    s.building.add(key)
    await vi.advanceTimersByTimeAsync(FUSE_MS + BLAST_WAIT_MAX_MS / 2)
    expect(Q().charges).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(BLAST_WAIT_MAX_MS / 2 + 2 * BLAST_WAIT_MS)
    expect(Q().charges).toHaveLength(0)
    expect(T().message).toBe(FIZZLED_UNLOADED)
    expect(quarryHooks.burning?.()).toEqual([])
    s.building.delete(key)
    expect(s.world.blockCs(...g)).not.toBe(EMPTY)
  })

  it('a read of storage that began before a blast, landing after it, lights no countdown for the charge already gone', async () => {
    await openSurveyed()
    const g = groundAt(6, 6)
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    const c = Q().charges[0]
    await vi.waitFor(async () => expect(await keptKeys()).toEqual([c.key]))
    const db = await openTerrainDb()
    const row = tidyKeptCharges(await readCharges(db, A), Date.now())[0]
    await Q().detonate(c.id)
    expect(Q().charges).toEqual([])
    // What that read saw: the row as it was before the blast took it.
    await addCharge(db, A, row)
    for (const f of quarryHooks.fieldReady) f(terrainSession!)
    await settle(80)
    expect(Q().charges).toEqual([])
    await takeCharge(db, A, row.key)
    db.close()
  })

  it('a tab asleep past a charge\'s end by more than two minutes: when its fuse fires late, it goes out with a word, never blasting late', async () => {
    await openSurveyed()
    const s = terrainSession!
    const g = groundAt(6, 6)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    const c = Q().charges[0]
    await vi.waitFor(async () => expect(await keptKeys()).toEqual([c.key]))
    const ops = pendingOps()
    // The wall clock moved on while the tab slept: armed more than FUSE_MS + KEPT_STALE_MS ago.
    useQuarry.setState({ charges: [{ ...c, armedWall: Date.now() - FUSE_MS - KEPT_STALE_MS - 1000 }] })
    await vi.advanceTimersByTimeAsync(FUSE_MS + 10)
    await vi.waitFor(() => expect(Q().charges).toHaveLength(0))
    expect(T().message).toBe(FIZZLED_STALE)
    expect(s.world.blockCs(...g)).not.toBe(EMPTY)
    expect(pendingOps()).toBe(ops)
    expect(Q().drops).toEqual([])
    await vi.waitFor(async () => expect(await keptKeys()).toEqual([]))
  })

  it('a tab coming back into view: a charge past its end by more than two minutes goes out at once, before any late fuse', async () => {
    await openSurveyed()
    const g = groundAt(6, 6)
    expect(Q().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    const c = Q().charges[0]
    await vi.waitFor(async () => expect(await keptKeys()).toEqual([c.key]))
    // Within the time: nothing happens.
    sweepStaleCharges()
    expect(Q().charges).toHaveLength(1)
    useQuarry.setState({ charges: [{ ...c, armedWall: Date.now() - FUSE_MS - KEPT_STALE_MS - 1000 }] })
    sweepStaleCharges()
    expect(Q().charges).toEqual([])
    expect(T().message).toBe(FIZZLED_STALE)
    expect(terrainSession!.world.blockCs(...g)).not.toBe(EMPTY)
    await vi.waitFor(async () => expect(await keptKeys()).toEqual([]))
    // Nor does a field read again light it.
    for (const f of quarryHooks.fieldReady) f(terrainSession!)
    await settle(80)
    expect(Q().charges).toEqual([])
  })

  it('a charge kept from more than two minutes past its end goes out with a word instead of blasting; one within them still blasts', async () => {
    const { g, row } = await keptAt(FUSE_MS + KEPT_STALE_MS + 5000, 'stale')
    const db = await openTerrainDb()
    // Another plane's waits for a field of that plane (where the same rule applies).
    await addCharge(db, A, { ...row, key: 'other-plane', plane: 1 })
    db.close()
    await openSurveyed()
    const s = terrainSession!
    const ops = pendingOps()
    await vi.waitFor(() => expect(T().message).toBe(FIZZLED_STALE))
    expect(Q().charges).toEqual([])
    expect(s.world.blockCs(...g)).not.toBe(EMPTY)
    expect(pendingOps()).toBe(ops)
    expect(relay.published).toEqual([])
    await vi.waitFor(async () => expect(await keptKeys()).toEqual(['other-plane']))
    // Within the two minutes: it blasts.
    if (T().active) await T().exit()
    reload()
    const db2 = await openTerrainDb()
    await takeCharge(db2, A, 'other-plane')
    await addCharge(db2, A, { ...row, key: 'recent', armedWall: Date.now() - FUSE_MS - 60_000 })
    db2.close()
    await openSurveyed()
    await vi.waitFor(() => expect(terrainSession!.world.blockCs(...g)).toBe(EMPTY), { timeout: RESTORE_GRACE_MS + 3000 })
    expect(await keptKeys()).toEqual([])
  }, 10_000)
})

describe('the drops', () => {
  /** A blast in the ground at (6, 6), away from where you stand; what it took. */
  async function blastNear(): Promise<{ c: [number, number, number]; taken: number }> {
    await openSurveyed()
    const g = groundAt(6, 6)
    const c: [number, number, number] = [g[0], g[1] - 1, g[2]]
    const before = snapshot(c, 3)
    Q().arm(c)
    await Q().detonate(Q().charges[0].id)
    return { c, taken: [...before.values()].filter((id) => id !== EMPTY).length }
  }

  it('one per block taken, each the block mining would carry, floating in its own cell for ten minutes', async () => {
    const t0 = Date.now()
    const { taken } = await blastNear()
    const drops = Q().drops
    expect(drops).toHaveLength(taken)
    expect(new Set(drops.map((d) => d.key)).size).toBe(taken)
    for (const d of drops) {
      expect(d.id).toBe(kindId(d.id))
      expect(d.expires).toBeGreaterThanOrEqual(t0 + DROP_LIFE_MS)
      expect(d.expires).toBeLessThanOrEqual(Date.now() + DROP_LIFE_MS)
    }
    expect(Q().owner).toBe(A)
  })

  it('walking into a drop\'s cell collects it: the count goes up by one, and it is gone', async () => {
    const { c } = await blastNear()
    const s = terrainSession!
    const o = s.world.origin
    const d = Q().drops.find((x) => x.key === cellKey(o.x + BigInt(c[0]), o.y + BigInt(c[1]), o.z + BigInt(c[2]), 0))!
    expect(d).toBeTruthy()
    // What the body takes there: the cell and the one over it.
    const above = Q().drops.filter((x) => x.key === cellKey(o.x + BigInt(c[0]), o.y + BigInt(c[1] + 1), o.z + BigInt(c[2]), 0)).length
    const had = T().inventory.counts[d.id] ?? 0
    const n = Q().drops.length
    // The blast is long enough to be folded, once storage has it.
    await vi.waitFor(() => expect(pendingOps()).toBe(0), 10_000)
    const ops = pendingOps()
    const at = { x: o.x + BigInt(c[0]), y: o.y + BigInt(c[1]), z: o.z + BigInt(c[2]) }
    useCyberspace.setState({ position: at, cursor: at })
    expect(Q().drops.find((x) => x === d)).toBeUndefined()
    expect(Q().drops).toHaveLength(n - 1 - above)
    await vi.waitFor(() => expect((T().inventory.counts[d.id] ?? 0) - had).toBeGreaterThanOrEqual(1), 10_000)
    // Collecting writes nothing to your layer and publishes nothing.
    expect(pendingOps()).toBe(ops)
    expect(relay.published).toEqual([])
  })

  it('a quick step collects what it passed through, not only where it lands', async () => {
    const { c } = await blastNear()
    const o = terrainSession!.world.origin
    const at = (dx: number) => ({ x: o.x + BigInt(c[0] + dx), y: o.y + BigInt(c[1] - 2), z: o.z + BigInt(c[2]) })
    useCyberspace.setState({ position: at(-3), cursor: at(-3) })
    const mid = cellKey(o.x + BigInt(c[0]), o.y + BigInt(c[1] - 2), o.z + BigInt(c[2]), 0)
    expect(Q().drops.some((d) => d.key === mid)).toBe(true)
    useCyberspace.setState({ position: at(3), cursor: at(3) })
    expect(Q().drops.some((d) => d.key === mid)).toBe(false)
  })

  it('evaporate at ten minutes, and not before', async () => {
    await blastNear()
    const n = Q().drops.length
    Q().prune(Date.now() + DROP_LIFE_MS - 2000)
    expect(Q().drops).toHaveLength(n)
    Q().prune(Date.now() + DROP_LIFE_MS + 1)
    expect(Q().drops).toHaveLength(0)
  })

  it('are kept per npub in IndexedDB: a reload within the ten minutes finds them, with the time they had left', async () => {
    await blastNear()
    const kept = Q().drops.map((d) => ({ key: d.key, expires: d.expires, id: d.id }))
    await settle(60)
    const db = await openTerrainDb()
    expect(tidyDrops(await readDrops(db, A), Date.now())).toHaveLength(kept.length)
    // Another identity keeps none of them.
    expect(tidyDrops(await readDrops(db, 'd'.repeat(64)), Date.now())).toEqual([])
    db.close()
    reload()
    useQuarry.setState({ drops: [], owner: '', version: 0 })
    await openSurveyed()
    await vi.waitFor(() => expect(Q().drops).toHaveLength(kept.length), { timeout: 3000 })
    // In any order (each drop is its own row now).
    const byKey = (a: { key: string }, b: { key: string }): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    expect(Q().drops.map((d) => ({ key: d.key, expires: d.expires, id: d.id })).sort(byKey)).toEqual([...kept].sort(byKey))
    // Past their time, a reload finds none.
    expect(tidyDrops(await (async () => { const d2 = await openTerrainDb(); const v = await readDrops(d2, A); d2.close(); return v })(), Date.now() + DROP_LIFE_MS + 1)).toEqual([])
  })

  it('are kept one row each: carrying a few deletes only theirs; a list an earlier build kept is read, then moved to rows', async () => {
    const db = await openTerrainDb()
    const now = Date.now()
    const owner = 'e'.repeat(64)
    const ds = [0, 1, 2, 3].map((i) => makeDrop(10n + BigInt(i), 0n, 0n, 0, 5, now))
    await addDrops(db, owner, ds)
    await carryDrops(db, owner, [ds[1]], (rows) => (rows[0] ? emptyInventory() : null))
    expect(tidyDrops(await readDrops(db, owner), now).map((d) => d.key).sort()).toEqual([ds[0], ds[2], ds[3]].map((d) => d.key).sort())
    // An earlier build's one row of them all.
    const older = 'f'.repeat(64)
    const old = [makeDrop(1n, 2n, 3n, 0, 7, now)]
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META, 'readwrite')
      tx.objectStore(META).put({ key: `${older}|drops`, value: old })
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error)
    })
    expect(tidyDrops(await readDrops(db, older), now).map((d) => d.key)).toEqual([old[0].key])
    await settle(30)
    const gone = await new Promise<unknown>((resolve) => { const r = db.transaction(META, 'readonly').objectStore(META).get(`${older}|drops`); r.onsuccess = () => resolve(r.result) })
    expect(gone).toBeUndefined()
    expect(tidyDrops(await readDrops(db, older), now).map((d) => d.key)).toEqual([old[0].key])
    db.close()
  })

  it('are never published: the blast\'s cells go out as mining\'s do, the drops never', async () => {
    useCyberspace.setState({ live: false })
    await blastNear()
    await settle(60)
    expect(relay.published).toEqual([])
    // Nothing in the store's code can publish: it imports no relay at all.
    const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../useQuarry.ts', import.meta.url), 'utf8'))
    expect(src).not.toMatch(/from '[^']*\/relay'/)
  })
})
