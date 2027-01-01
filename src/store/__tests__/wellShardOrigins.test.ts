/**
 * wellShardOrigins.test.ts - shard origins below a gravity well's surface (owner, 2027-01-01: "Shard origins below the
 * surface, stored like above-surface cells. Well chunks continue below k = 0 ... Shards only; the shard must reach above
 * the ground; auto-settle the lowest point onto the ground on place"). lib/wellGrid/shardPose.ts settleOrigin puts a
 * placed shard's origin into the layer of its column that rests its lowest point on the aimed cell's floor, in shell -1
 * (k -32 to -1) when its body stands over its origin; store/wellBuilds.ts keeps it by that cell, with its seat, through
 * a reload; lib/wellGrid/wellKey.ts keys shell -1 as it keys the surface. Nothing is sent.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newShard, type ShardModel } from 'sno-core/shards'
import { chunkOf, gridOf, pointAt, type Cell } from '../../lib/wellGrid/wellGrid'
import { buriedFrom, modelPoints, settleLayers, settleOrigin, wellShardMatrix } from '../../lib/wellGrid/shardPose'
import { wellChunkKey, wellChunkLookup, wellColumnLookups } from '../../lib/wellGrid/wellKey'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { buildsOf, mineOnWell, placeShardOnWell, placedWell, resetWellBuildForTest, settledShardCell, shardSeatedAt, shardWallsOf, useWellBuilds, wellPlaceAim, type WellAim } from '../wellBuilds'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const g = gridOf(32)!
const AT = { x: (5n << 12n) + 2000n, y: (9n << 12n) + 2000n, z: (2n << 12n) + 2000n }
type V3 = [number, number, number]

/** A closed box from `lo` to `hi`, in model units from the shard's origin (a stand-in shape; no kit piece is a fixture). */
function box(name: string, lo: V3, hi: V3): ShardModel {
  const vertices: ShardModel['vertices'] = []
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
    const t = [x, y, z].map((v) => Math.round(v * 120))
    const p = t.map((v) => Math.floor(v / 120)) as V3
    const r = t.map((v, n) => v - p[n] * 120) as V3
    vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
  }
  const faces: Array<[number, number, number]> = []
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, c], [a, c, d])
  return { ...newShard(name), mode: 'solid', vertices, faces }
}

/**
 * The lowest and highest of a shard's points standing in `c` at `spin`, size `unit`, along its own up, as heights from
 * the well's centre (its foot's distance plus the height over it); and the nearest of them to the centre.
 */
function reach(model: ShardModel, c: Cell, spin: number, unit = 0): [number, number, number] {
  const m = wellShardMatrix(g, c, spin)
  const foot = [m[12], m[13], m[14]]
  const rho = Math.hypot(foot[0], foot[1], foot[2])
  const up = foot.map((x) => x / rho)
  let lo = Infinity, hi = -Infinity, near = Infinity
  for (const v of modelPoints(model.vertices, 2 ** unit, 120)) {
    const p = [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r])
    const along = p[0] * up[0] + p[1] * up[1] + p[2] * up[2]
    lo = Math.min(lo, along); hi = Math.max(hi, along); near = Math.min(near, Math.hypot(p[0], p[1], p[2]))
  }
  return [lo, hi, near]
}

const ground: Cell = { f: 2, i: 40, j: 29, k: 0 }

describe('settling a shard onto the ground (lib/wellGrid/shardPose.ts settleOrigin)', () => {
  const cases: Array<[string, ShardModel, (k: number) => boolean]> = [
    ['its body 2 gibsons over its origin: the origin goes under the ground, into shell -1', box('Floating', [-1, 2, -1], [1, 4, 1]), (k) => k < 0 && k >= -32],
    ['its origin at its foot: on the ground cell itself', box('Post', [-0.5, 0, -0.5], [0.5, 3, 0.5]), (k) => k === 0],
    ['its origin in its middle: a layer or more over the ground', box('Centred', [-1, -2, -1], [1, 2, 1]), (k) => k >= 2],
    ['wide and flat, 16 across with its origin at its foot: its base on the ground, its corners over the curve', box('Slab', [-8, 0, -8], [8, 0.5, 8]), (k) => k === 0],
  ]
  for (const [name, model, layer] of cases) {
    it(name, () => {
      for (const spin of [0, 90, 37]) {
        const o = settleOrigin(g, ground, spin, modelPoints(model.vertices, 1, 120))
        expect({ f: o.f, i: o.i, j: o.j }).toEqual({ f: ground.f, i: ground.i, j: ground.j })
        expect(layer(o.k)).toBe(true)
        const [lo, hi] = reach(model, o, spin)
        // Within half a layer of the ground (sunk at most half, floating less than half), and reaching above it.
        expect(lo).toBeGreaterThanOrEqual(g.r - g.h / 2 - 1e-9)
        expect(lo).toBeLessThan(g.r + g.h / 2)
        expect(hi).toBeGreaterThan(g.r)
        // The nearest layer: one up or one down is farther from the ground.
        for (const d of [-1, 1]) expect(Math.abs(reach(model, { ...o, k: o.k + d }, spin)[0] - g.r)).toBeGreaterThanOrEqual(Math.abs(lo - g.r) - 1e-9)
      }
    })
  }
  it('on a build: its lowest point within half a layer of the seat\'s floor, three layers up', () => {
    const model = box('Floating', [-1, 2, -1], [1, 4, 1])
    const seat = { ...ground, k: 3 }
    const o = settleOrigin(g, seat, 0, modelPoints(model.vertices, 1, 120))
    const [lo] = reach(model, o, 0)
    expect(Math.abs(lo - (g.r + 3 * g.h))).toBeLessThanOrEqual(g.h / 2 + 1e-9)
  })
  it('the spec draft\'s vectors (§9.5): (2, 40, 29, -3) from the ground, (2, 40, 29, 0) from a build 3 up; an exact half sinks', () => {
    const model = box('Floating', [-1, 2, -1], [1, 4, 1])
    expect(settleOrigin(g, ground, 0, modelPoints(model.vertices, 1, 120))).toEqual({ ...ground, k: -3 })
    expect(settleOrigin(g, { ...ground, k: 3 }, 0, modelPoints(model.vertices, 1, 120))).toEqual({ ...ground, k: 0 })
    expect(reach(model, { ...ground, k: -3 }, 0)[0] - g.r).toBeCloseTo(2 - 3 * g.h, 9)
    // Lowest point 1.5 layers over its origin: one layer down floats half a layer, two sink half; it sinks.
    expect(settleLayers(g, 1.5 * g.h)).toBe(-2)
    expect(settleLayers(g, 0)).toBe(0)
  })
  it('thin and over its origin: settled half a layer down it has no point over the ground, and is not placed', () => {
    // 0.2 thick, half a gibson over its origin: the nearest layer (k -1) sinks it out of sight.
    const model = box('Thin', [-1, 0.5, -1], [1, 0.7, 1])
    const pts = modelPoints(model.vertices, 1, 120)
    const o = settleOrigin(g, ground, 0, pts)
    expect(o.k).toBe(-1)
    expect(buriedFrom(g, ground, o, pts)).toBe(true)
    expect(buriedFrom(g, ground, { ...ground, k: 0 }, pts)).toBe(false)
  })
  it('bigger (SCALE 2^1): settled at its own size', () => {
    const model = box('Floating', [-1, 2, -1], [1, 4, 1])
    const o = settleOrigin(g, ground, 0, modelPoints(model.vertices, 2, 120))
    const [lo, hi] = reach(model, o, 0, 1)
    expect(o.k).toBeLessThan(-4)
    expect(lo).toBeGreaterThanOrEqual(g.r - g.h / 2 - 1e-9)
    expect(lo).toBeLessThan(g.r + g.h / 2)
    expect(hi).toBeGreaterThan(g.r)
  })
})

describe('shell -1 keyed as the surface (lib/wellGrid/wellKey.ts)', () => {
  it('a cell under the ground is in shell -1 of the chunk under the surface chunk, its layer counted from the shell\'s floor', () => {
    expect(chunkOf({ f: 2, i: 40, j: 29, k: -1 })).toEqual({ f: 2, ci: 1, cj: 0, shell: -1, x: 8, y: 31, z: 29 })
    expect(chunkOf({ f: 2, i: 40, j: 29, k: -32 })).toEqual({ f: 2, ci: 1, cj: 0, shell: -1, x: 8, y: 0, z: 29 })
    expect(chunkOf({ f: 2, i: 40, j: 29, k: 0 })).toEqual({ f: 2, ci: 1, cj: 0, shell: 0, x: 8, y: 0, z: 29 })
  })
  it('the same recipe with the shell byte 0xff, and both of a column asked for together', () => {
    const L = Uint8Array.from({ length: 32 }, (_, i) => i)
    const W = `placed:${'a'.repeat(64)}:32`
    const under = wellChunkKey(L, W, 2, 1, 0, -1)
    expect(under.length).toBe(32)
    expect(wellChunkLookup(under)).not.toBe(wellChunkLookup(wellChunkKey(L, W, 2, 1, 0, 0)))
    expect(wellColumnLookups(L, W, 2, 1, 0)).toEqual([wellChunkLookup(wellChunkKey(L, W, 2, 1, 0, 0)), wellChunkLookup(under)])
    expect(() => wellChunkKey(L, W, 2, 1, 0, -2)).toThrow()
  })
})

describe('placed, kept and reloaded (store/wellBuilds.ts)', () => {
  beforeEach(() => { localStorage.clear(); setWellBuildForTest(true); resetWellBuildForTest(); useWellBuilds.setState({ wells: [placedWell(AT, 0)] }) })
  afterEach(() => { resetWellBuildForTest(); setWellBuildForTest(null) })

  /** The aim from over the ground, looking down at it a few cells ahead: its target is a ground cell (k 0). */
  function aimAtGround(): WellAim {
    const eye = pointAt(g, 2, 40.5, 33.5, 2.5)
    const at = pointAt(g, 2, 40.5, 29.5, 0)
    const f = (q: readonly number[]) => ({ x: q[0] + 0.5, y: q[1] + 0.5, z: q[2] + 0.5 })
    const aim = wellPlaceAim(AT, 0, f(eye), { x: at[0] - eye[0], y: at[1] - eye[1], z: at[2] - eye[2] }, null, 3, true)
    expect(aim?.target?.k).toBe(0)
    expect(aim?.air).toBeFalsy()
    return aim!
  }

  it('a shard whose body stands over its origin: kept by its origin\'s cell under the ground, met at its seat, gone when mined', () => {
    const model = box('Floating', [-1, 2, -1], [1, 4, 1])
    const aim = aimAtGround()
    const seat = aim.target!
    expect(placeShardOnWell(aim, 'floating', model, 0, 0)).toBe(true)
    const W = useWellBuilds.getState().wells[0].id
    const b = buildsOf(W)
    expect(b.shards.size).toBe(1)
    const [key] = [...b.shards.keys()]
    const k = Number(key.split(':')[3])
    expect(k).toBeLessThan(0)
    expect(key).toBe(`${seat.f}:${seat.i}:${seat.j}:${k}`)
    // Nothing kept but the entry itself: its origin cell, spin and size.
    expect(b.lifted.size).toBe(0)
    // Drawn where the ghost stood: the same cell the ghost's settle gives.
    expect(settledShardCell(g, seat, b.spins.get(key) ?? 0, model, 0)).toEqual({ ...seat, k })
    // Met at its seat (the aimed cell): PLACE again there is refused, the aim stops there.
    expect(shardSeatedAt(W, seat)).toBe(key)
    expect(placeShardOnWell(aim, 'floating', model, 0, 0)).toBe(true)
    expect(b.shards.size).toBe(1)
    // Reloaded: the same cell, under the ground, and the same seat.
    resetWellBuildForTest()
    useWellBuilds.setState({ wells: [placedWell(AT, 0)] })
    expect(buildsOf(W).shards.get(key)).toBe('floating')
    expect(buildsOf(W).lifted.size).toBe(0)
    expect(shardSeatedAt(W, seat)).toBe(key)
    // The aim stops at its seat now, as at any shard: MINE there takes it, with everything kept beside it.
    const eye = pointAt(g, 2, 40.5, 33.5, 2.5)
    const at = pointAt(g, seat.f, seat.i + 0.5, seat.j + 0.5, 0.5)
    const met = wellPlaceAim(AT, 0, { x: eye[0] + 0.5, y: eye[1] + 0.5, z: eye[2] + 0.5 }, { x: at[0] - eye[0], y: at[1] - eye[1], z: at[2] - eye[2] }, null, 3, true)
    expect(met?.hit.cell).toEqual(seat)
    mineOnWell(met!)
    expect(buildsOf(W).shards.size).toBe(0)
    expect(shardSeatedAt(W, seat)).toBe(null)
  })

  it('another device, or this one reloaded, with only the entry (origin cell, spin, size) and the model: drawn at the same height, met at the same seat', () => {
    const model = box('Floating', [-1, 2, -1], [1, 4, 1])
    const aim = aimAtGround()
    const seat = aim.target!
    expect(placeShardOnWell(aim, 'floating', model, 0, 0)).toBe(true)
    const w = useWellBuilds.getState().wells[0]
    const here = shardWallsOf(w).map((x) => [...x.min, ...x.max])
    expect(here.length).toBe(1)
    // Its lowest point within half a layer of the ground.
    const [key] = [...buildsOf(w.id).shards.keys()]
    const [f, i, j, k] = key.split(':').map(Number)
    const [lo] = reach(model, { f, i, j, k }, buildsOf(w.id).spins.get(key) ?? 0)
    expect(lo).toBeGreaterThanOrEqual(g.r - g.h / 2 - 1e-9)
    expect(lo).toBeLessThan(g.r + g.h / 2)
    const kept = JSON.parse(localStorage.getItem(`onosendai:well-build:cells:${w.id}`)!)
    const models = localStorage.getItem('onosendai:well-build:models')!
    // The other device: a fresh store holding the entry's fields and the model, nothing of this device's own.
    localStorage.clear()
    localStorage.setItem(`onosendai:well-build:cells:${w.id}`, JSON.stringify({ v: 2, shards: kept.shards, spins: kept.spins ?? {}, units: kept.units ?? {} }))
    localStorage.setItem('onosendai:well-build:models', models)
    resetWellBuildForTest()
    useWellBuilds.setState({ wells: [placedWell(AT, 0)] })
    const there = shardWallsOf(useWellBuilds.getState().wells[0]).map((x) => [...x.min, ...x.max])
    expect(there.length).toBe(1)
    for (let n = 0; n < 6; n++) expect(there[0][n]).toBeCloseTo(here[0][n], 9)
    expect(shardSeatedAt(w.id, seat)).toBe([...buildsOf(w.id).shards.keys()][0])
  })

  it('a shard that would sink out of sight is not placed', () => {
    const aim = aimAtGround()
    expect(placeShardOnWell(aim, 'thin', box('Thin', [-1, 0.5, -1], [1, 0.7, 1]), 0, 0)).toBe(true)
    expect(buildsOf(useWellBuilds.getState().wells[0].id).shards.size).toBe(0)
  })

  it('kept before origins were: its cell is its seat, lifted as then; an entry under the ground with no seat is not read', () => {
    const W = useWellBuilds.getState().wells[0].id
    localStorage.setItem(`onosendai:well-build:cells:${W}`, JSON.stringify({ v: 1, blocks: {}, shards: { '2:40:29:0': 'old', '2:41:29:-3': 'stray', '2:42:29:-2': 'seated' }, sinks: { '2:42:29:-2': 2 } }))
    resetWellBuildForTest()
    useWellBuilds.setState({ wells: [placedWell(AT, 0)] })
    expect([...buildsOf(W).shards.keys()]).toEqual(['2:40:29:0', '2:42:29:-2'])
    expect([...buildsOf(W).lifted]).toEqual(['2:40:29:0'])
    expect(shardSeatedAt(W, ground)).toBe('2:40:29:0')
  })
})
