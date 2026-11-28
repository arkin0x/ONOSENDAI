/**
 * clipTangent.test.ts - where a hidden shard is cut at its region, now that
 * a shard's origin is drawn at its gibson's low corner (DECK-0003 §1.12;
 * owner, 2026-11-28), so a shape built on whole units ends on whole gibsons,
 * where the region walls are, and the cut is the walls themselves (owner,
 * 2026-11-28: "with corner-based shard origins, the regions will cut
 * naturally, we don't need that margin anymore").
 *
 * From 2026-11-15 until then the cut ran half a gibson outside every wall,
 * because a shape built on whole units, drawn from its gibson's centre, ended
 * half a gibson from a wall and two such shapes from neighbouring regions
 * could never meet at one.
 */

import { describe, expect, it } from 'vitest'
import { flatten, fromPayload, type ShardModel } from 'sno-core/shards'
import { REGION_CUT_MARGIN, FRAME_CENTRE, boxContains, regionBox, type Box } from '../clip'
import { placedPose } from '../pose'
import { shardGeometry } from '../../scene/ShardMesh'
import type { Position, ViewAxes } from '../space'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }

/** A point in model units (multiples of 1/120) as a whole vertex and its ticks (DECK-0003 §1.2). */
function split(p: number[]): { v: number[]; t: number[] } {
  const v = p.map((c) => Math.floor(c))
  return { v, t: p.map((c, i) => Math.round((c - v[i]) * 120)) }
}

function model(name: string, points: number[][], faces: number[][], unit = 0): ShardModel {
  const parts = points.map(split)
  const vertices = parts.map((q) => q.v)
  const s = fromPayload({ v: 2, name, unit, mode: 'solid', vertices, ticks: parts.map((q) => q.t), colors: vertices.map(() => 1), faces }, `${name}-${JSON.stringify(points)}-${unit}`)
  if (!s) throw new Error(name)
  return s
}

/** A closed box from lo to hi, in model units, wound outward. */
function slab(lo: number[], hi: number[], unit = 0): ShardModel {
  const points = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]])
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
  return model('slab', points, quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]), unit)
}

/** A single flat quad lying in the plane x = `x`, across y and z from -1 to 1 (model units). */
function sheetAt(x: number): ShardModel {
  return model('sheet', [[x, -1, -1], [x, 1, -1], [x, 1, 1], [x, -1, 1]], [[0, 1, 2], [0, 2, 3]])
}

/** A region corner well away from zero, with low bits clear up to 2^12. */
const WALL: Position = { x: (3n << 60n) + (5n << 12n), y: (7n << 50n) + (9n << 12n), z: (11n << 40n) + (2n << 12n) }
const at = (dx: number, dy = 100, dz = 100): Position => ({ x: WALL.x + BigInt(dx), y: WALL.y + BigInt(dy), z: WALL.z + BigInt(dz) })

/** What a shard hidden at `p` in a region of height `h` draws, as gibsons on x from the wall WALL.x, and how many of its faces survive whole. */
function drawnX(s: ShardModel, p: Position, h: number, margin?: number): { lo: number; hi: number; triangles: number; whole: boolean; box: Box } {
  const box = regionBox(p, h, s.unit, AXES, margin)
  const g = shardGeometry(s, box, placedPose(AXES))
  // Whole: every vertex of the shape lies inside the cut, so nothing of it is cut away.
  const whole = boxContains(box, flatten(s, placedPose(AXES)).positions)
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < g.positions.length; i += 3) { lo = Math.min(lo, g.positions[i]); hi = Math.max(hi, g.positions[i]) }
  const per = 2 ** s.unit
  // The shard's frame sits at its coordinate, its gibson's low corner (shardOrigin).
  const origin = Number(p.x - WALL.x)
  return { lo: origin + lo * per, hi: origin + hi * per, triangles: g.index.length / 3, whole, box }
}

describe('the cut is the region walls', () => {
  it('is the region walls themselves, with a margin only when a caller asks for one', () => {
    expect(REGION_CUT_MARGIN).toBe(0)
    // Hidden one gibson in from the low corner of a 2^4 region: walls at -1 and +15 about its frame.
    const p = at(1)
    expect(regionBox(p, 4, 0, AXES).min[0]).toBe(-1)
    expect(regionBox(p, 4, 0, AXES).max[0]).toBe(15)
    expect(regionBox(p, 4, 0, AXES, 0.5).min[0]).toBe(-1.5)
    // The out axis points the other way: 4 gibsons into its 2^4 region on z,
    // and the frame one gibson up Z from its coordinate (space.ts
    // shardOriginPoint): walls at -5 and +11 about it, flipped.
    expect(regionBox(p, 4, 0, AXES).min[2]).toBe(-11)
    expect(regionBox(p, 4, 0, AXES).max[2]).toBe(5)
    // In model units at unit 1: half of every gibson figure.
    expect(regionBox(p, 4, 1, AXES).max[0]).toBe(7.5)
  })
})

describe('a face on the cut is drawn, a face past it is cut', () => {
  // A 16 room centred on its origin, hidden at its region's middle gibson,
  // base + 8: it spans base + 0 to base + 16, the region exactly.
  it('draws a whole-unit room that fills its region whole', () => {
    const d = drawnX(slab([-8, -1, -2], [8, 1, 2]), at(8), 4)
    expect([d.lo, d.hi, d.whole]).toEqual([0, 16, true])
  })

  it('cuts a slab one gibson over its low wall at the wall', () => {
    const d = drawnX(slab([-8, -1, -2], [8, 1, 2]), at(7), 4)
    expect([d.lo, d.hi, d.whole]).toEqual([0, 15, false])
  })

  it('keeps a face lying in a wall itself, on either side', () => {
    // Hidden at base + 15 (the top gibson of a 2^4 region): the high wall is 1 out.
    expect(drawnX(sheetAt(1), at(15), 4).triangles).toBe(2)
    // Hidden at base + 0: the low wall is at the frame's origin.
    expect(drawnX(sheetAt(0), at(0), 4).triangles).toBe(2)
  })

  it('drops a face lying just past a wall, and cuts a slab that crosses it at the wall', () => {
    expect(drawnX(sheetAt(1 + 1 / 120), at(15), 4).triangles).toBe(0)
    expect(drawnX(sheetAt(-1 / 120), at(0), 4).triangles).toBe(0)
    const d = drawnX(slab([-8, -1, -2], [8, 1, 2]), at(10), 4)
    expect([d.lo, d.hi]).toEqual([2, 16])
  })

  it('draws a one-gibson cube built from its origin whole in the top gibson and the bottom one', () => {
    const cube = slab([0, 0, 0], [1, 1, 1])
    const top = drawnX(cube, at(15), 4)
    expect([top.lo, top.hi, top.whole]).toEqual([15, 16, true])
    const bottom = drawnX(cube, at(0), 4)
    expect([bottom.lo, bottom.hi, bottom.whole]).toEqual([0, 1, true])
  })
})

describe('shapes across a region wall', () => {
  // The wall between two 2^12 regions is at WALL.x + 4096; call it x = 4096.
  const H = 12
  const W = 4096

  it('whole-unit tiles whose edges fall on the wall meet there, each whole in its own region', () => {
    const tile = slab([-32, -16, -32], [32, 0, 32])
    // A tile hidden at c spans c - 32 to c + 32.
    const a = drawnX(tile, at(W - 32), H)
    const b = drawnX(tile, at(W + 32), H)
    expect([a.hi, b.lo]).toEqual([W, W])
    expect(a.whole && b.whole).toBe(true)
  })

  it('a tile that crosses the wall is cut at it, and its neighbour that ends short of the wall is as far from it as it ends short', () => {
    // Edges one gibson below the wall: the upper tile reaches back over it by 1, and is cut there.
    const tile = slab([-32, -16, -32], [32, 0, 32])
    const a = drawnX(tile, at(W - 33), H)
    const b = drawnX(tile, at(W + 31), H)
    expect([a.hi, b.lo]).toEqual([W - 1, W])
  })

  it('puts both regions\' cuts on the wall between them', () => {
    const lowCut = drawnX(slab([-1, -1, -1], [1, 1, 1]), at(W - 1), H).box.max[0] + (W - 1)
    const highCut = drawnX(slab([-1, -1, -1], [1, 1, 1]), at(W), H).box.min[0] + W
    expect([lowCut, highCut]).toEqual([W, W])
  })

  it('two floors that both reach deep across the wall meet at it and never overlap', () => {
    const floor = slab([-8, -1, -2], [8, 0, 2])
    const low = drawnX(floor, at(W - 4), H)
    const high = drawnX(floor, at(W + 3), H)
    expect([low.hi, high.lo]).toEqual([W, W])
  })
})

describe('WALK cuts its walls at the same walls', () => {
  it('a wall cut at the walls is half a gibson from the centre of the next region\'s first gibson', () => {
    // Hidden at the top gibson of a 2^4 region: WALK measures from the
    // gibson's centre (walkerShift), so the high wall is half a gibson out,
    // and the next walker is a whole gibson out.
    const box = regionBox(at(15), 4, 0, AXES, REGION_CUT_MARGIN, FRAME_CENTRE)
    expect(box.max[0]).toBe(0.5)
    // Exact in a float, at every unit: no wall lands a rounding error off it.
    for (const unit of [0, 1, 3]) {
      const b = regionBox(at(15), 4, unit, AXES, REGION_CUT_MARGIN, FRAME_CENTRE)
      expect(Math.fround(b.max[0])).toBe(b.max[0])
    }
  })
})
