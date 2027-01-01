/**
 * craft.test.ts - the crafted materials' shapes (lib/materials/craft): two chunks agree about a piece on the wall
 * between them, a phone's budget of triangles, what lets light by, and that a walker is stopped by what is drawn and
 * by nothing else.
 */

import '../../../../test/materialsOn'
import { CONNECT } from '../cells'

// The shapes that change with the arrangement, kept behind the switch (cells.ts CONNECT; the app draws blocks: blocks.test.ts).
CONNECT.on = true
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

import { buildCraft as build, type CraftPiece } from '../build'
import { Cells, CHROME, COIL, crafted, fieldOf, GLASS, HULL, LENS, PAD, STRUT, THRUSTER } from '../cells'
import { FLOATS, type CraftFacets } from '../kit'
import { onePiece, pieceAt, pieceCorners } from '../one'
import { solidBoxes } from '../solid'
import { chunkField } from '../field'
import { clearTable } from '../../../terrain/blocks'
import { aroundIndex, craftedForLight } from '../../../terrain/light'
import { CHUNK_CELLS, TerrainWorld } from '../../../terrain/world'
import { craftWallItems, terrainWallItems } from '../../../terrain/walls'
import { chunkOf } from '../../../terrain/coords'
import { clearWalls, type WallItem } from '../../../../store/walkWalls'
import { standing, walkStep } from '../../../../store/walkStep'
import type { Position } from '../../../space'

const ALL = [HULL, CHROME, GLASS, STRUT, COIL, THRUSTER, LENS]
const see = clearTable()
/** A build within its limit (limits.test.ts has the rest). */
const buildCraft = (...a: Parameters<typeof build>): CraftPiece | null => { const p = build(...a); if (p === 'blocks') throw new Error('past its limit'); return p }
const STONE = 1
type Read = (x: number, y: number, z: number) => number

/** Every material's board: a loose one, a row, a wall that turns a corner and a post, 33 cells. */
const board = (id: number): Read => {
  const at = new Map<string, number>()
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, v: number): void => { for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) at.set(`${x},${y},${z}`, v) }
  box(-9, -1, -9, 12, -1, 9, STONE)
  box(0, 0, 4, 0, 0, 4, id); box(2, 0, 2, 6, 0, 2, id); box(1, 0, -2, 6, 2, -2, id); box(6, 0, -1, 6, 2, 0, id); box(8, 0, 1, 8, 2, 1, id)
  return (x, y, z) => at.get(`${x},${y},${z}`) ?? 0
}

/** A piece's triangles as places in space, in one fixed order. Moved a hair, so no corner sits where a rounding could go either way. */
function triangles(f: CraftFacets, off: readonly number[]): string[] {
  const at = (i: number): string => [0, 1, 2].map((a) => (f.floats[i * FLOATS + a] + off[a] + 0.00023).toFixed(3)).join(',')
  const out: string[] = []
  for (let t = 0; t < f.indices.length; t += 3) out.push([at(f.indices[t]), at(f.indices[t + 1]), at(f.indices[t + 2])].join(' '))
  return out
}
const count = (p: CraftPiece | null): number => (p ? (p.solid.indices.length + p.glass.indices.length) / 3 : 0)

describe('the pieces', () => {
  it('are the same whichever chunk draws them: a board across a chunk corner is one board', () => {
    for (const id of ALL) {
      const read = board(id)
      const whole = buildCraft(fieldOf(32, [100, 100, 100], (x, y, z) => read(x - 12, y - 12, z - 12)), see)!
      const parts: string[] = [], glass: string[] = []
      // The same board with the corner of eight chunks in the middle of its wall.
      for (const cx of [0, 1]) for (const cy of [0, 1]) for (const cz of [0, 1]) {
        const o = [32 * cx - 20, 32 * cy - 20, 32 * cz - 20]
        const p = buildCraft(fieldOf(32, [(100 + o[0]) & 255, (100 + o[1]) & 255, (100 + o[2]) & 255], (x, y, z) => read(x + o[0] - 12, y + o[1] - 12, z + o[2] - 12)), see)
        if (p) { parts.push(...triangles(p.solid, o)); glass.push(...triangles(p.glass, o)) }
      }
      expect(parts.sort(), `${id}`).toEqual(triangles(whole.solid, [0, 0, 0]).sort())
      expect(glass.sort(), `${id}`).toEqual(triangles(whole.glass, [0, 0, 0]).sort())
    }
  })

  it('keep to the phone\'s budget of triangles a cell, and fewer far away', () => {
    const most: Record<number, number> = { [HULL]: 14, [CHROME]: 9, [GLASS]: 17, [STRUT]: 48, [COIL]: 62, [THRUSTER]: 103, [LENS]: 35 }
    for (const id of ALL) {
      const read = board(id), f = fieldOf(32, [0, 0, 0], (x, y, z) => read(x - 12, y - 12, z - 12)), p = buildCraft(f, see)
      expect(count(p) / 33, `${id}`).toBeLessThanOrEqual(most[id])
      expect(count(buildCraft({ ...f, look: 'far' }, see)), `${id}`).toBeLessThanOrEqual(count(p))
    }
  })

  it('a loose one stays within a block of its cell, and is one shape made once', () => {
    for (const id of ALL) {
      const p = onePiece(id)!
      expect(onePiece(id)).toBe(p)
      for (const c of pieceCorners(p).corners) for (const v of c) { expect(v).toBeGreaterThan(-0.6); expect(v).toBeLessThan(1.6) }
    }
    expect(onePiece(STONE)).toBeNull()
  })

  it('the ghost in a gap shows what fills it once placed: a pane or a row that begins in a neighbour too', () => {
    /** The part of a piece's surface inside a cell, by its triangles' middles sampled over them. */
    const inside = (f: CraftFacets, c: readonly number[]): number => {
      let n = 0
      const v = (i: number, a: number): number => f.floats[f.indices[i] * FLOATS + a]
      for (let t = 0; t < f.indices.length; t += 3) for (let u = 0.02; u < 1; u += 0.04) for (let w = 0.02; w < 1 - u; w += 0.04) {
        if ([0, 1, 2].every((a) => Math.abs(v(t, a) * (1 - u - w) + v(t + 1, a) * u + v(t + 2, a) * w - c[a] - 0.5) < 0.499)) n++
      }
      return n
    }
    for (const id of ALL) {
      const gap = [10, 10, 10] as const, wall: Read = (x, y, z) => (z === 10 && x >= 7 && x <= 13 && y >= 7 && y <= 12 ? id : 0)
      const read: Read = (x, y, z) => (x === gap[0] && y === gap[1] && z === gap[2] ? 0 : wall(x, y, z))
      const { piece, corner, whole } = pieceAt(id, [110, 110, 110], (x, y, z) => read(x + gap[0], y + gap[1], z + gap[2]), see)
      const placed = buildCraft(fieldOf(32, [100, 100, 100], wall), see)!
      const at = [corner, corner, corner]
      expect(whole).toBe(false)
      expect(inside(piece!.solid, at) + inside(piece!.glass, at), `${id}`).toBeGreaterThan(0)
      expect([inside(piece!.solid, at), inside(piece!.glass, at)], `${id}`).toEqual([inside(placed.solid, gap), inside(placed.glass, gap)])
    }
    expect(pieceAt(HULL, [0, 0, 0], () => 0, see).whole).toBe(true)
  })

  it('a Lens takes the colour of the glowing block it sits on, from the next chunk too, and is dark without one', () => {
    const bytes = (p: CraftPiece): string => Buffer.from(p.solid.bytes).toString('hex')
    // The Lens in this chunk's lowest cells; what it sits on is the chunk below's.
    const on = (under: number): CraftPiece => buildCraft(fieldOf(32, [0, 0, 0], (x, y, z) => (x === 5 && z === 5 ? (y === 0 ? LENS : y === -1 ? under : 0) : y === -1 ? STONE : 0)), see)!
    const dark = on(STONE), cyan = on(42), pink = on(43)
    expect(bytes(cyan)).not.toEqual(bytes(dark))
    expect(bytes(cyan)).not.toEqual(bytes(pink))
    expect(triangles(cyan.solid, [0, 0, 0])).toEqual(triangles(pink.solid, [0, 0, 0]))
    expect(bytes(on(STONE))).toEqual(bytes(dark))
  })

  it('a Coil is dark at rest, and lit along a run the field says is sounding', () => {
    const run: Read = (x, y, z) => (y === 3 && z === 5 && x >= 4 && x <= 8 ? COIL : 0)
    const f = fieldOf(32, [0, 0, 0], run), g = new Cells(f, see)
    const rest = buildCraft(f, see)!, loud = buildCraft({ ...f, sounding: [g.index([6, 3, 5])] }, see)!
    expect(triangles(loud.solid, [0, 0, 0])).toEqual(triangles(rest.solid, [0, 0, 0]))
    expect(Buffer.from(loud.solid.bytes).equals(Buffer.from(rest.solid.bytes))).toBe(false)
    expect(Buffer.from(buildCraft({ ...f, sounding: [] }, see)!.solid.bytes).equals(Buffer.from(rest.solid.bytes))).toBe(true)
  })

  it('a chunk\'s field is its own cells and PAD of every neighbour\'s', () => {
    const blocks = Array.from({ length: 27 }, (_, i) => Uint8Array.from({ length: CHUNK_CELLS }, (_v, c) => ((c * 7 + i * 31) % 250) + 1))
    const around: Uint8Array[] = []
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) around[aroundIndex(dx, dy, dz)] = blocks[(dx + 1) + 3 * (dy + 1) + 9 * (dz + 1)]
    const same = fieldOf(32, [0, 0, 0], (x, y, z) => blocks[(x < 0 ? 0 : x > 31 ? 2 : 1) + 3 * (y < 0 ? 0 : y > 31 ? 2 : 1) + 9 * (z < 0 ? 0 : z > 31 ? 2 : 1)][(x & 31) | ((z & 31) << 5) | ((y & 31) << 10)])
    expect(Buffer.compare(Buffer.from(chunkField(around, [0, 0, 0]).blocks), Buffer.from(same.blocks))).toBe(0)
  })
})

describe('its shaders', () => {
  // A phone's chip makes no number of a bare power, normalize or backwards smoothstep, and the bloom spreads one into a black square (ships/skiff/sound.ts).
  const text = Object.values(import.meta.glob('../../../../terrain/craftMaterial.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0]
  const shaders = [...text.matchAll(/\/\* glsl \*\/ `([\s\S]*?)\n`/g)].map((m) => m[1])

  it('leave with numbers only', () => {
    expect(shaders).toHaveLength(4)
    const all = shaders.join('\n')
    expect(all.match(/gl_FragColor = .*/g)).toEqual(['gl_FragColor = vec4(sound(col), sound(alpha));', 'gl_FragColor = vec4(sound(col), sound(a));', 'gl_FragColor = vec4(0.0, 0.0, 0.0, sound(a));', 'gl_FragColor = vec4(sound(col), sound(a));'])
    expect(all).not.toMatch(/\bnormalize\(/)
    for (const m of all.matchAll(/\bpow\(([^;]*);/g)) expect(m[1]).toMatch(/^clamp\([^;]*1e-5, 1\.0\)/)
    for (const m of all.matchAll(/smoothstep\((-?[\d.]+), (-?[\d.]+)(?=[,\s])/g)) expect(Number(m[1]), m[0]).toBeLessThan(Number(m[2]))
    for (const m of all.matchAll(/\bdown\((-?[\d.]+), (-?[\d.]+),/g)) expect(Number(m[1]), m[0]).toBeLessThan(Number(m[2]))
  })
})

describe('light', () => {
  it('passes a loose piece and a row, and not a wall of plates', () => {
    const b = new Uint8Array(CHUNK_CELLS), at = (x: number, y: number, z: number): number => x | (z << 5) | (y << 10)
    b[at(5, 5, 5)] = HULL
    for (let x = 10; x < 15; x++) b[at(x, 5, 5)] = HULL
    for (let x = 10; x < 15; x++) for (let y = 10; y < 15; y++) b[at(x, y, 5)] = HULL
    const around: Array<Uint8Array | null> = new Array(27).fill(null)
    around[aroundIndex(0, 0, 0)] = b
    const out = craftedForLight(around as Parameters<typeof craftedForLight>[0])[aroundIndex(0, 0, 0)]!
    const stops = (c: number): boolean => out[c] === HULL
    expect(stops(at(5, 5, 5))).toBe(false)
    expect(stops(at(12, 5, 5))).toBe(false)
    expect(stops(at(12, 12, 5))).toBe(true)
  })
})

const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const
const FLOOR = 10, SHIP = 1.4
let origin: { x: bigint; y: bigint; z: bigint }
let world: TerrainWorld
/** Eight chunks of open space over a stone floor, with what `put` sets, as walls. */
function field(put: (set: (x: number, y: number, z: number, id: number) => void) => void, floor = true): WallItem[] {
  origin = chunkOf(0x1234560n, 0x2345670n, 0x3456780n, 0)
  world = new TerrainWorld(origin as never, AXES as never)
  for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) { const s = world.slotAt(x, y, z, true); if (s) world.setBlocks(s.key, new Uint8Array(CHUNK_CELLS), new Uint8Array(CHUNK_CELLS)) }
  if (floor) for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) world.setCs(x, FLOOR, z, STONE)
  put((x, y, z, id) => world.setCs(x, y, z, id))
  return terrainWallItems(world)
}
const cs = (x: number, y: number, z: number): Position => ({ x: origin.x + BigInt(x), y: origin.y + BigInt(y), z: origin.z + BigInt(z) }) as Position
const back = (p: Position): number[] => [Number(p.x - origin.x), Number(p.y - origin.y), Number(p.z - origin.z)]
/** Eight steps along +z from z 4: the last cell, and the highest stood on. */
function across(items: WallItem[], x: number, gravity: boolean): { z: number; top: number } {
  let p = cs(x, FLOOR + 1, 4), top = 0
  for (let k = 0; k < 8; k++) { p = walkStep(p, 'z', 1, 1n, items, gravity, undefined, SHIP).to; top = Math.max(top, back(p)[1]) }
  return { z: back(p)[2], top }
}

describe('walking into them', () => {
  beforeEach(() => clearWalls())

  it('a wall of any holds you in the cell beside it, walking and flying, at its middle and its edge', () => {
    for (const id of ALL) for (const gravity of [true, false]) for (const x of [4, 8, 12]) {
      clearWalls()
      const items = field((set) => { for (let i = 4; i <= 12; i++) for (let y = 1; y <= 5; y++) set(i, FLOOR + y, 8, id) })
      expect(across(items, x, gravity), `${id} at ${x}`).toEqual({ z: 7, top: FLOOR + 1 })
    }
  })

  it('no way out of a closed room of any, across a chunk border too, and no less room in it than in one of stone', () => {
    let stone = 0
    for (const id of [STONE, ...ALL]) {
      clearWalls()
      const lo = 28, hi = 34, on = (v: number): boolean => v === lo || v === hi
      const items = field((set) => { for (let x = lo; x <= hi; x++) for (let y = lo; y <= hi; y++) for (let z = lo; z <= hi; z++) if (on(x) || on(y) || on(z)) set(x, y, z, id) }, false)
      const seen = new Set<string>(), next: Position[] = [cs(31, 31, 31)]
      while (next.length) {
        const p = next.pop()!, c = back(p)
        if (seen.has(`${c}`)) continue
        seen.add(`${c}`)
        for (const v of c) { expect(v, `${id} got out at ${c}`).toBeGreaterThan(lo); expect(v, `${id} got out at ${c}`).toBeLessThan(hi) }
        for (const axis of ['x', 'y', 'z'] as const) for (const dir of [1, -1] as const) next.push(walkStep(p, axis, dir, 1n, items, false, undefined, SHIP).to)
      }
      if (id === STONE) stone = seen.size
      expect(seen.size, `${id}`).toBeGreaterThanOrEqual(Math.max(stone, 100))
    }
  })

  it('no invisible block round a plate: what stops you is as thin as what is drawn', () => {
    const items = field((set) => { for (let i = 4; i <= 12; i++) for (let y = 1; y <= 5; y++) set(i, FLOOR + y, 8, HULL) })
    expect(items.length).toBeGreaterThan(0)
    const plate = fieldOf(1, [0, 0, 0], (_x, _y, z) => (z === 0 ? HULL : 0))
    const [b, ...more] = solidBoxes(new Cells(plate, see), [0, 0, 0])
    expect(more).toEqual([])
    expect(b[5] - b[2]).toBeCloseTo(0.26)
    // A loose shard on the floor is walked over, where a block is climbed.
    clearWalls()
    expect(across(field((set) => set(8, FLOOR + 1, 8, HULL)), 8, true)).toEqual({ z: 12, top: FLOOR + 1 })
    clearWalls()
    expect(across(field((set) => set(8, FLOOR + 1, 8, STONE)), 8, true)).toEqual({ z: 12, top: FLOOR + 2 })
  })

  it('the boxes never reach past what is drawn by more than a twelfth of a block', () => {
    for (const id of ALL) {
      const read = board(id), f = fieldOf(32, [0, 0, 0], (x, y, z) => read(x - 12, y - 12, z - 12)), g = new Cells(f, see), p = buildCraft(f, see)!
      const lo = [99, 99, 99], hi = [-99, -99, -99]
      for (const s of [p.solid, p.glass]) for (let i = 0; i < s.floats.length; i += FLOATS) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], s.floats[i + a]); hi[a] = Math.max(hi[a], s.floats[i + a]) }
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (crafted(read(x - 12, y - 12, z - 12))) {
        for (const b of solidBoxes(g, [x, y, z])) for (let a = 0; a < 3; a++) {
          const c = [x, y, z][a] + 0.5
          expect(c + b[a], `${id}`).toBeGreaterThanOrEqual(lo[a] - 1 / 12)
          expect(c + b[a + 3], `${id}`).toBeLessThanOrEqual(hi[a] + 1 / 12)
        }
      }
    }
  })

  it('a deck of plates is landed on and walked, never fallen through', () => {
    for (const id of ALL) {
      clearWalls()
      const items = field((set) => { for (let x = 4; x <= 12; x++) for (let z = 4; z <= 12; z++) set(x, FLOOR + 4, z, id) })
      let p = walkStep(cs(8, FLOOR + 9, 5), 'y', -1, 16n, items, true).to
      expect(back(p), `${id}`).toEqual([8, FLOOR + 5, 5])
      for (let k = 0; k < 6; k++) { p = walkStep(p, 'z', 1, 1n, items, true, undefined, SHIP).to; expect(standing(p, items, true)).toBe(true) }
      expect(back(p)).toEqual([8, FLOOR + 5, 11])
    }
  })
})

describe('a change', () => {
  it('within PAD of a chunk\'s crafted pieces marks it to be drawn again, and its walls are made again', () => {
    field((set) => { for (let y = 1; y <= 3; y++) set(31, FLOOR + y, 8, HULL) })
    const near = world.slotAt(0, 0, 0)!
    near.crafted = true
    near.dirty = false
    const before = craftWallItems(world, near)
    expect(craftWallItems(world, near)).toBe(before)
    // The next chunk's first cells: the post becomes part of a wall.
    for (let y = 1; y <= 3; y++) world.setCs(32, FLOOR + y, 8, HULL)
    expect(near.dirty).toBe(true)
    expect(craftWallItems(world, near)[0].shard.vertices).not.toEqual(before[0].shard.vertices)
    expect(PAD).toBe(8)
  })

  it('any number of them leaves the walls a fresh look would make', () => {
    field(() => {})
    let seed = 7
    const rnd = (n: number): number => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; return seed % n }
    const slots = world.slots.filter((s) => s.blocks)
    const plain = (items: WallItem[]): string[] => items.map((i) => `${i.key} ${JSON.stringify(i.shard.vertices)}`).sort()
    for (let k = 0; k < 60; k++) {
      for (let j = 0; j < 6; j++) world.setCs(24 + rnd(16), 24 + rnd(16), 24 + rnd(16), rnd(3) ? 64 + rnd(7) : 0)
      const kept = slots.map((s) => plain(craftWallItems(world, s)))
      if (k % 6) continue
      // The same blocks in a world never looked at.
      const fresh = new TerrainWorld(origin as never, AXES as never)
      for (const s of slots) { fresh.slotAt(s.off[0], s.off[1], s.off[2], true); fresh.setBlocks(s.key, s.blocks!.slice(), s.blocks!.slice()) }
      expect(kept).toEqual(slots.map((s) => plain(craftWallItems(fresh, fresh.slotByKey(s.key)!))))
    }
  })
})
