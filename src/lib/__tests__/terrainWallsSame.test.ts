/**
 * terrainWallsSame.test.ts - the walls WALK stands on (lib/terrain/walls.ts) and the world's block lookups
 * (lib/terrain/world.ts blockCs, naturalCs, locate) give exactly what they gave before they stopped making garbage
 * (Swarm Pod barrage freezes, 2026-12-18).
 *
 * The expected results in fixtures/terrainWallsSame.json were recorded from the code as it was on origin/v2 at
 * cb1d0a3d, before the change (RECORD_WALLS=1 writes them again). The run covers surveyed chunks, a chunk not
 * loaded and one loaded late, edits inside a chunk and on its borders, strikes that clear blocks across chunk
 * borders and corners, a redraw of a chunk's blocks, a chunk dropped, liquids, and a seeded barrage where some
 * chunks are looked at only now and then, so a neighbour can change several times between looks. At every look it
 * checks every wall item (its key, place, plane, flags, and its shard's vertices and faces; not the shard's random
 * id or time) and which items are the very ones the chunk gave at its last look (WALK rebuilds only new shards).
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { TerrainWorld, type ChunkSlot } from '../terrain/world'
import { chunkWallItems, terrainWallItems } from '../terrain/walls'
import { generate } from '../terrain/generate'
import { chunkOf } from '../terrain/coords'
import { EMPTY } from '../terrain/blocks'
import type { WallItem } from '../../store/walkWalls'

const FIXTURE = fileURLToPath(new URL('./fixtures/terrainWallsSame.json', import.meta.url))
const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const

interface Look { label: string; count: number; hash: string; kept: string }
interface Recorded { looks: Look[]; lookups: string[] }

/** A small seeded random source, so the barrage is the same every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** An item as plain data: everything but the shard's random id and its time. */
function plain(item: WallItem): string {
  const { id: _id, updatedAt: _at, ...shard } = item.shard as WallItem['shard'] & { id?: string; updatedAt?: number }
  return JSON.stringify({ key: item.key, at: [String(item.at.x), String(item.at.y), String(item.at.z)], height: item.height, plane: item.plane, mine: item.mine, terrain: item.terrain, shard })
}

function run(): Recorded {
  const origin = chunkOf(0x1234560n, 0x2345670n, 0x3456780n, 0)
  const world = new TerrainWorld(origin, AXES as never)
  const looks: Look[] = []
  const lookups: string[] = []
  // What each chunk gave at its last look, by its key: which items are kept is part of the behaviour.
  const last = new Map<string, Set<unknown>>()
  const look = (label: string, only?: ChunkSlot[]): void => {
    const h = createHash('sha256')
    let count = 0
    let kept = ''
    for (const slot of only ?? world.slots) {
      const items = chunkWallItems(world, slot)
      const before = last.get(slot.key)
      h.update(`#${slot.key};`)
      for (const it of items) {
        h.update(plain(it))
        kept += before?.has(it) ? '1' : '0'
      }
      kept += '|'
      count += items.length
      last.set(slot.key, new Set(items))
    }
    looks.push({ label, count, hash: h.digest('hex'), kept })
  }
  const lookupHash = (): void => {
    const h = createHash('sha256')
    const row = new Uint8Array(99 * 2)
    for (let y = -33; y < 66; y++) for (let z = -33; z < 66; z++) {
      for (let x = -33; x < 66; x++) {
        row[2 * (x + 33)] = world.blockCs(x, y, z)
        row[2 * (x + 33) + 1] = world.naturalCs(x, y, z) ? 1 : 0
      }
      h.update(row)
    }
    for (let y = -33; y < 66; y += 7) for (let z = -33; z < 66; z += 5) for (let x = -33; x < 66; x += 3) {
      const at = world.locate(x, y, z)
      h.update(`${at.slot?.key ?? '-'}:${at.cell};${world.slotAtCs(x, y, z)?.key ?? '-'}|`)
    }
    lookups.push(h.digest('hex'))
  }
  const gen = (x: number, y: number, z: number): ChunkSlot => {
    const slot = world.slotAt(x, y, z, true)!
    const g = generate(slot.base)
    world.setBlocks(slot.key, g.blocks, g.blocks.slice())
    return slot
  }
  const box = (x0: number, y0: number, z0: number, n: number, id: number): void => {
    for (let y = y0; y < y0 + n; y++) for (let z = z0; z < z0 + n; z++) for (let x = x0; x < x0 + n; x++) world.setCs(x, y, z, id)
  }

  // Surveyed chunks, 2 by 2 by 2, and one held but not generated (open space), and one never held.
  for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) gen(x, y, z)
  const late = world.slotAt(-1, 0, 0, true)!
  look('surveyed')
  lookupHash()
  look('nothing changed')

  // One block mined inside a cube; then blocks placed on chunk borders, in the ground and in the air.
  for (let y = 9; y < 15; y++) world.setCs(12, y, 12, EMPTY)
  look('mined inside')
  world.setCs(31, 40, 10, 1); world.setCs(32, 40, 10, 2); world.setCs(10, 31, 40, 3); world.setCs(10, 32, 40, 13)
  world.setCs(40, 10, 31, 8); world.setCs(40, 10, 32, 42); world.setCs(0, 20, 20, 5); world.setCs(-1, 20, 20, 5)
  look('placed on borders')
  // A liquid on a border: a block, but walked through.
  world.setCs(31, 41, 10, 11); world.setCs(32, 41, 10, 12)
  look('liquids on a border')

  // A strike across the corner where all eight chunks meet, looked at only in the chunk it began in first.
  box(30, 30, 30, 4, EMPTY)
  look('strike at the corner, one chunk', [world.slotAt(0, 0, 0)!])
  look('strike at the corner, all')
  box(29, 2, 29, 5, EMPTY)
  box(2, 29, 29, 5, 6)
  look('strikes across edges')

  // The chunk next door comes in late, then a redraw of another's blocks (what others shared).
  const g = generate(late.base)
  world.setBlocks(late.key, g.blocks, g.blocks.slice())
  look('late neighbour loaded')
  lookupHash()
  const s100 = world.slotAt(1, 0, 0)!
  const redraw = s100.blocks!.slice()
  for (let y = 0; y < 32; y += 3) for (let z = 0; z < 32; z += 2) redraw[0 | (z << 5) | (y << 10)] = redraw[0 | (z << 5) | (y << 10)] ? EMPTY : 4
  redraw[5 | (5 << 5) | (5 << 10)] = 7
  world.setBlocks(s100.key, s100.generated!, redraw)
  look('redraw of a neighbour')
  world.setBlocks(s100.key, s100.generated!, redraw.slice())
  look('redraw with nothing changed')

  // A chunk dropped: its neighbours' borders read open space.
  world.drop(world.slotAt(0, 1, 0)!)
  look('dropped a chunk')
  lookupHash()

  // A neighbour let go and loaded again with other blocks, brought to the version the old one had, while another
  // neighbour changed: the chunk between them is looked at only after both.
  const s000 = world.slotAt(0, 0, 0)!
  const s001 = world.slotAt(0, 0, 1)!
  look('before a neighbour is replaced')
  world.drop(s001)
  const back = world.slotAt(0, 0, 1, true)!
  const other = s001.blocks!.slice()
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x += 2) other[x | (y << 10)] = other[x | (y << 10)] ? EMPTY : 1
  world.setBlocks(back.key, s001.generated!, other)
  // As many changes as the old one had had. A chunk that comes back begins past every version held before it (world.ts
  // lives), so the two are the same only when made so by hand: the walls must be right even then.
  const LIFE = 2 ** 24
  for (let i = 0; back.version % LIFE < s001.version % LIFE; i++) world.setCs(16, 16, 48, i % 2 ? EMPTY : 3)
  expect(back.version).toBeGreaterThan(s001.version)
  back.version = s001.version
  world.setCs(32, 20, 5, world.blockCs(32, 20, 5) ? EMPTY : 2)
  look('neighbour replaced at the same version', [s000])
  look('neighbour replaced, all')

  // A barrage: seeded strikes, mostly on or near chunk borders, some placing, each batch looked at by all chunks or
  // by only a few (a neighbour can then change several times between a chunk's looks).
  const rnd = mulberry32(0xf00d)
  const near = (): number => 32 * Math.floor(rnd() * 3) + Math.floor(rnd() * 6) - 3
  const any = (): number => Math.floor(rnd() * 66) - 2
  for (let batch = 0; batch < 24; batch++) {
    for (let k = 0; k < 3; k++) {
      const p = [near(), any(), any()]
      const turn = Math.floor(rnd() * 3)
      const [x, y, z] = [p[turn % 3], p[(turn + 1) % 3], p[(turn + 2) % 3]]
      const n = 1 + Math.floor(rnd() * 4)
      const id = rnd() < 0.25 ? [1, 3, 11, 42][Math.floor(rnd() * 4)] : EMPTY
      box(x - 1, y - 1, z - 1, n, id)
    }
    if (batch % 3 === 2) look(`barrage ${batch}, some`, world.slots.filter((_, i) => i % 2 === batch % 2))
    else look(`barrage ${batch}`)
  }
  // Every chunk once more, through terrainWallItems, the publisher's way.
  const h = createHash('sha256')
  const all = terrainWallItems(world)
  for (const it of all) h.update(plain(it))
  looks.push({ label: 'terrainWallItems', count: all.length, hash: h.digest('hex'), kept: '' })
  lookupHash()
  return { looks, lookups }
}

describe('walls and block lookups are what they were', () => {
  it('gives the very walls, kept items and lookups the code gave before', () => {
    const got = run()
    if (process.env.RECORD_WALLS === '1' || !existsSync(FIXTURE)) {
      writeFileSync(FIXTURE, JSON.stringify(got, null, 1) + '\n')
      if (process.env.RECORD_WALLS !== '1') throw new Error('no fixture: written; run again')
    }
    const want = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Recorded
    // The run really covers walls: many items, and some kept and some made again at the looks after a change.
    expect(got.looks.length).toBe(want.looks.length)
    expect(got.looks[0].count).toBeGreaterThan(50)
    for (let i = 0; i < want.looks.length; i++) expect(got.looks[i], want.looks[i].label).toEqual(want.looks[i])
    expect(got.lookups).toEqual(want.lookups)
  }, 120_000)

  it('block lookups follow chunks coming and going, near the origin and far from it', () => {
    const origin = chunkOf(0x1234560n, 0x2345670n, 0x3456780n, 0)
    const world = new TerrainWorld(origin, AXES as never)
    for (const [cx, far] of [[0, 0], [2000, 64000]] as const) {
      const x = 32 * cx + 5
      // Asked for while not held: open space, and asked again (now kept) still open.
      expect(world.blockCs(x, 3, far + 4)).toBe(EMPTY)
      expect(world.blockCs(x, 3, far + 4)).toBe(EMPTY)
      const slot = world.slotAt(cx, 0, Math.floor((far + 4) / 32), true)!
      expect(world.blockCs(x, 3, far + 4)).toBe(EMPTY)
      const blocks = new Uint8Array(32768)
      blocks[5 | (((far + 4) & 31) << 5) | (3 << 10)] = 7
      world.setBlocks(slot.key, new Uint8Array(32768), blocks)
      expect(world.blockCs(x, 3, far + 4)).toBe(7)
      expect(world.slotAtCs(x, 3, far + 4)).toBe(slot)
      expect(world.locate(x, 3, far + 4).slot).toBe(slot)
      world.drop(slot)
      expect(world.blockCs(x, 3, far + 4)).toBe(EMPTY)
      expect(world.slotAtCs(x, 3, far + 4)).toBeNull()
      // The map changed by hand: lookups follow it too.
      world.chunks.set(`${cx},0,${Math.floor((far + 4) / 32)}`, slot)
      expect(world.blockCs(x, 3, far + 4)).toBe(7)
      world.chunks.clear()
      expect(world.blockCs(x, 3, far + 4)).toBe(EMPTY)
    }
  })
})
