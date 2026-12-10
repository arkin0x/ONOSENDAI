/**
 * walkBodyRoom.test.ts - a walker never walks in under something lying a
 * little above the ground (store/walkStep.ts BODY_ROOM; arkinox,
 * 2026-12-02: "spots where I still fall into the
 * surface oddly"). The walker is a point, so a level step went in under a
 * fallen log or a rock whose underside was over that point, and the eye,
 * more than a gibson up, was inside it or pulled down to the ground. Now
 * under GRAVITY such a place is held as a face is: climbed onto when it can
 * be, else not entered. A way a gibson and a half tall and an overhang
 * higher than that still walk. With gravity off the body holds you too
 * (arkinox, 2026-12-08: the avatar collides with its bounding box), so you
 * fly in under only what your body fits under. The shapes are boxes made
 * here: no kit piece is a fixture.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import type { AxisName, Position } from '../../lib/space'
import { clearWalls, stepLimit, type WallItem } from '../walkWalls'
import { standing, walkStep } from '../walkStep'
import { bodyOf } from '../walkBody'

/** The shards' origin, in the middle of a region so no clip cuts them. */
const AT: Position = { x: (1n << 50n) + (1n << 39n), y: (1n << 50n) + (1n << 39n), z: (1n << 50n) + (1n << 39n) }
const rel = (x: number, y: number, z: number): Position => ({ x: AT.x + BigInt(x), y: AT.y + BigInt(y), z: AT.z + BigInt(z) })
const off = (p: Position): [number, number, number] => [Number(p.x - AT.x), Number(p.y - AT.y), Number(p.z - AT.z)]

type V3 = [number, number, number]

/** A closed box from `lo` to `hi` in gibsons from its origin (multiples of 1/120), at unit 0. Model axes are cyberspace axes. */
function boxes(name: string, c: Constrain, list: Array<[V3, V3]>, extra: Partial<ShardModel> = {}): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const [lo, hi] of list) {
    const base = vertices.length
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
      const t = [x, y, z].map((v) => Math.round(v * 120))
      const p = t.map((v) => Math.floor(v / 120)) as V3
      const r = t.map((v, n) => v - p[n] * 120) as V3
      vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
    }
    // Corner index: x*4 + y*2 + z.
    for (const [a, b, cc, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) {
      faces.push([base + a, base + b, base + cc], [base + a, base + cc, base + d])
    }
  }
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces, ...extra }, c)
}

let n = 0
const item = (shard: ShardModel, at: Position = AT): WallItem => ({ key: `k${n++}`, at: { ...at }, height: 84, plane: 1, shard })

/** Ground whose top is 0.06 under the walker's line (y 0), as a landscape's often is. */
const GROUND: [V3, V3] = [[-10, -2, -10], [10, -0.06, 10]]
const walkStepG = (from: Position, axis: AxisName, dir: 1 | -1, length: bigint, items: readonly WallItem[]) => walkStep(from, axis, dir, length, items, true)

beforeEach(() => clearWalls())

describe('something lying a little above the ground is climbed onto, never walked in under', () => {
  it('a log whose underside is 0.46 over the ground: the step goes up onto it', () => {
    const log = item(boxes('Log', 'all', [[[-10, 0.4, 2], [10, 0.8, 3]]]))
    const items = [item(boxes('Ground', 'all', [GROUND])), log]
    expect(standing(rel(0, 0, 1), items, true)).toBe(true)
    // Measured along the walker's line alone the way is clear: it passes under the log.
    expect(stepLimit(rel(0, 0, 1), 'z', 1, 1n, items).reach).toBe(1n)
    // The press climbs onto it instead, and stands on its top.
    const on = walkStepG(rel(0, 0, 1), 'z', 1, 1n, items)
    expect(off(on.to)).toEqual([0, 1, 2])
    expect(standing(on.to, items, true)).toBe(true)
    // And down off its far side, onto the ground again.
    expect(off(walkStepG(rel(0, 0, 1), 'z', 1, 3n, items).to)).toEqual([0, 0, 4])
  })

  it('a rock whose underside is 0.46 over the ground and too tall to climb: held, the rock named', () => {
    const rock = item(boxes('Rock', 'all', [[[-10, 0.4, 2], [10, 3.5, 3]]]))
    const items = [item(boxes('Ground', 'all', [GROUND])), rock]
    const held = walkStepG(rel(0, 0, 1), 'z', 1, 1n, items)
    expect(off(held.to)).toEqual([0, 0, 1])
    expect(held.by?.key).toBe(rock.key)
  })

  it('a log high enough over a sloping ground that the point fits, but not the eye: held all the same', () => {
    // Ground 0.85 under the walker, the underside 0.58 over it: 1.43 between them, less than BODY_ROOM.
    const items = [item(boxes('Ground', 'all', [[[-10, -2, -10], [10, -0.85, 10]]])), item(boxes('Log', 'all', [[[-10, 0.58, 2], [10, 3.5, 3]]]))]
    expect(off(walkStepG(rel(0, 0, 1), 'z', 1, 1n, items).to)).toEqual([0, 0, 1])
  })

  it('a way a gibson and a half tall still walks, and so does an overhang higher than that', () => {
    const tunnel = [item(boxes('Floor', 'all', [[[-10, -2, -10], [10, -0.5, 10]]])), item(boxes('Roof', 'all', [[[-10, 1, 2], [10, 3, 6]]]))]
    expect(off(walkStepG(rel(0, 0, 0), 'z', 1, 8n, tunnel).to)).toEqual([0, 0, 8])
    clearWalls()
    const overhang = [item(boxes('Ground', 'all', [GROUND])), item(boxes('Overhang', 'all', [[[-10, 1.6, 2], [10, 3, 6]]]))]
    expect(off(walkStepG(rel(0, 0, 0), 'z', 1, 8n, overhang).to)).toEqual([0, 0, 8])
  })

  it('a log with something low over its top: not climbed in under that either, held', () => {
    // Log top 0.8, a slab's underside 1.6: on the log there is 0.8 of room.
    const items = [item(boxes('Ground', 'all', [GROUND])), item(boxes('Log', 'all', [[[-10, 0.4, 2], [10, 0.8, 3]]])), item(boxes('Slab', 'all', [[[-10, 1.6, 2], [10, 3, 3]]]))]
    const held = walkStepG(rel(0, 0, 1), 'z', 1, 1n, items)
    expect(off(held.to)).toEqual([0, 0, 1])
    // The WALL chip names what left no room: the slab, not the log climbed.
    expect(held.by?.key).toBe(items[2].key)
  })

  it('already under something wide and low (flown in, then gravity on): walks on under it and out, never trapped', () => {
    const table = item(boxes('Table', 'all', [[[-3, 1.2, -3], [3, 1.6, 3]]]))
    const items = [item(boxes('Ground', 'all', [GROUND])), table]
    for (const [axis, dir] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
      const to = off(walkStepG(rel(0, 0, 0), axis, dir, 8n, items).to)
      expect(to[axis === 'x' ? 0 : 2]).toBe(8 * dir)
    }
  })

  it('with gravity along another axis (down is -x), the log is climbed the same way', () => {
    // The same log turned: ground under -x, the log's underside 0.46 over it.
    const items = [item(boxes('Ground', 'all', [[[-2, -10, -10], [-0.06, 10, 10]]])), item(boxes('Log', 'all', [[[0.4, -10, 2], [0.8, 10, 3]]]))]
    const down = { axis: 'x', dir: -1 } as const
    expect(standing(rel(0, 0, 1), items, true, down)).toBe(true)
    expect(off(walkStep(rel(0, 0, 1), 'z', 1, 1n, items, true, down).to)).toEqual([1, 0, 2])
  })

  it('with gravity off you fly at your height: held at the log as walking is, in under it only with a body that fits', () => {
    const items = [item(boxes('Ground', 'all', [GROUND])), item(boxes('Log', 'all', [[[-10, 0.4, 2], [10, 0.8, 3]]]))]
    // Never lifted onto it in flight: held at its near side.
    expect(off(walkStep(rel(0, 0, 1), 'z', 1, 3n, items, false).to)).toEqual([0, 0, 1])
    // A body lower than the 0.46 under it flies in under it and out, as the point did.
    expect(off(walkStep(rel(0, 0, 1), 'z', 1, 3n, items, false, undefined, 0.4).to)).toEqual([0, 0, 4])
  })

  it('a flat avatar (0 tall) still needs a gibson of room: held at the log, never in under it with its eye inside (review of #1207)', () => {
    const items = [item(boxes('Ground', 'all', [GROUND])), item(boxes('Log', 'all', [[[-10, 0.4, 2], [10, 3.5, 3]]]))]
    const flat = bodyOf({ ...newShard('Flat'), vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 0, 1], c: [1, 1, 1] }] })
    expect(flat).toBe(1)
    expect(off(walkStep(rel(0, 0, 1), 'z', 1, 1n, items, true, undefined, flat).to)).toEqual([0, 0, 1])
    expect(off(walkStep(rel(0, 0, 1), 'z', 1, 1n, items, false, undefined, flat).to)).toEqual([0, 0, 1])
  })

  it('ground whose top is on a whole gibson, the walker standing on it: the room is counted from there, the log climbed', () => {
    // Thick ground, its top in the walker's own plane and its bottom out of reach.
    const thick: [V3, V3] = [[-10, -3, -10], [10, 0, 10]]
    const items = [item(boxes('Ground', 'all', [thick])), item(boxes('Log', 'all', [[[-10, 0.4, 2], [10, 0.8, 3]]]))]
    expect(standing(rel(0, 0, 1), items, true)).toBe(true)
    expect(off(walkStepG(rel(0, 0, 1), 'z', 1, 1n, items).to)).toEqual([0, 1, 2])
    clearWalls()
    // A slab whose bottom is 1.2 down: measured past its top, the room would look like 1.6.
    const slab = [item(boxes('Slab', 'all', [[[-10, -1.2, -10], [10, 0, 10]]])), item(boxes('Rock', 'all', [[[-10, 0.4, 2], [10, 3.5, 3]]]))]
    const held = walkStepG(rel(0, 0, 1), 'z', 1, 1n, slab)
    expect(off(held.to)).toEqual([0, 0, 1])
    expect(held.by?.key).toBe(slab[1].key)
    clearWalls()
    // And a way a gibson and a half tall over such ground still walks.
    const tunnel = [item(boxes('Floor', 'all', [thick])), item(boxes('Roof', 'all', [[[-10, 1.5, 2], [10, 3, 6]]]))]
    expect(off(walkStepG(rel(0, 0, 0), 'z', 1, 8n, tunnel).to)).toEqual([0, 0, 8])
  })

  it('already under a low roof while the floor rises toward the way out (room 1.35, 1.25, 1.15): walks out all the same', () => {
    const items = [
      item(boxes('Floor', 'all', [[[-10, -2, -10], [10, -0.26, 0.5]], [[-10, -2, 0.5], [10, -0.16, 1.5]], [[-10, -2, 1.5], [10, -0.06, 10]]])),
      item(boxes('Roof', 'all', [[[-10, 1.09, -10], [10, 3, 3.5]]])),
    ]
    expect(off(walkStepG(rel(0, 0, 0), 'z', 1, 6n, items).to)).toEqual([0, 0, 6])
    // Out from under it, the low way back in is held again.
    expect(off(walkStepG(rel(0, 0, 6), 'z', -1, 6n, items).to)).toEqual([0, 0, 4])
  })

  it('fallen into a crack a gibson wide between undercut boulders: walks out under them, never held on every side', () => {
    // A shaft at x 0..1, z 0..1 among boulders 0.4 over the ground; the three
    // pieces over the walker's corner are a little higher (0.5), so every
    // step from it goes in under less room than it has.
    const cell = (x0: number, z0: number, x1: number, z1: number, under: number): [V3, V3] => [[x0, under, z0], [x1, 4, z1]]
    const items = [
      item(boxes('Ground', 'all', [GROUND])),
      item(boxes('Boulders', 'all', [
        cell(-6, -6, -1, 7, 0.4), cell(2, -6, 7, 7, 0.4), cell(-1, -6, 2, -1, 0.4), cell(-1, 2, 2, 7, 0.4),
        cell(-1, -1, 0, 0, 0.5), cell(0, -1, 1, 0, 0.5), cell(-1, 0, 0, 1, 0.5),
        cell(1, -1, 2, 0, 0.4), cell(1, 0, 2, 1, 0.4), cell(-1, 1, 0, 2, 0.4), cell(0, 1, 1, 2, 0.4), cell(1, 1, 2, 2, 0.4),
      ])),
    ]
    expect(standing(rel(0, 0, 0), items, true)).toBe(true)
    for (const [axis, dir] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
      const to = off(walkStepG(rel(0, 0, 0), axis, dir, 1n, items).to)
      expect(to[axis === 'x' ? 0 : 2]).toBe(dir)
    }
  })

  it('a refusal that names an object no one can see over the log says so, so its outline can flash', () => {
    const ghost = item(boxes('Ghost', 'all', [[[-10, 1.6, 2], [10, 3, 3]]], { opacity: 0 }))
    const items = [item(boxes('Ground', 'all', [GROUND])), item(boxes('Log', 'all', [[[-10, 0.4, 2], [10, 0.8, 3]]])), ghost]
    const held = walkStepG(rel(0, 0, 1), 'z', 1, 1n, items)
    expect(off(held.to)).toEqual([0, 0, 1])
    expect(held.by?.key).toBe(ghost.key)
    expect(held.unseen).toBe(true)
  })
})

describe('on a lattice shard, the point a whole gibson over the floor: something at head height is never climbed onto (review of #1207)', () => {
  // The floor's top on a whole gibson (0), the walker standing 1 over it, so
  // a block whose underside is 1 to 2 over the floor is in the point's own
  // plane: held at the point with the feet's level clear, it is the body
  // alone that meets it, and the step lifts by 1 at most.
  const FLOOR: [V3, V3] = [[-10, -1, -10], [10, 0, 10]]
  /** The gibsons four presses along +z from (0, 1, 0) end on, each press measured with `body`. */
  const press = (list: Array<[V3, V3]>, body: number): V3[] => {
    clearWalls()
    const items = [item(boxes('Lattice', 'all', [FLOOR, ...list]))]
    expect(standing(rel(0, 1, 0), items, true)).toBe(true)
    let at = rel(0, 1, 0)
    const trail: V3[] = []
    for (let k = 0; k < 4; k++) { at = walkStep(at, 'z', 1, 1n, items, true, undefined, body).to; trail.push(off(at)) }
    return trail
  }

  it.each([1, 1.4, 2])('a floating block from 1 to 2 (body %s): held in front of it, never lifted onto its top', (body) => {
    expect(press([[[-3, 1, 2], [3, 2, 3]]], body)).toEqual([[0, 1, 1], [0, 1, 1], [0, 1, 1], [0, 1, 1]])
    // A lattice block a gibson wide, the walker's line along its edge: the same.
    expect(press([[[0, 1, 2], [1, 2, 3]]], body)).toEqual([[0, 1, 1], [0, 1, 1], [0, 1, 1], [0, 1, 1]])
  })

  it.each([1, 1.4, 2])('a lintel from 1 to 2 over a doorway (body %s): held at the door, never lifted onto the lintel', (body) => {
    const door: Array<[V3, V3]> = [[[-3, 0, 2], [-1, 3, 3]], [[1, 0, 2], [3, 3, 3]], [[-1, 1, 2], [1, 2, 3]]]
    expect(press(door, body)).toEqual([[0, 1, 1], [0, 1, 1], [0, 1, 1], [0, 1, 1]])
  })

  it.each([1, 1.4, 2])('a roof a gibson thick from 1 to 2 over a way a gibson tall (body %s): held at its edge, never lifted onto it', (body) => {
    expect(press([[[-3, 1, 2], [3, 2, 8]]], body)).toEqual([[0, 1, 1], [0, 1, 1], [0, 1, 1], [0, 1, 1]])
  })

  it.each([1, 1.4, 2])('a roof whose underside is 1.01 over the floor (body %s): held at its edge (the point meets it within a hair), never lifted onto it', (body) => {
    expect(press([[[-3, 1.01, 2], [3, 2.01, 8]]], body)).toEqual([[0, 1, 1], [0, 1, 1], [0, 1, 1], [0, 1, 1]])
  })

  it.each([1, 1.4, 2])('stairs and logs still climb (body %s): risers of 1 and 2, and a log lying a little over the floor', (body) => {
    expect(press([[[-3, 0, 2], [3, 1, 8]]], body)).toEqual([[0, 1, 1], [0, 2, 2], [0, 2, 3], [0, 2, 4]])
    expect(press([[[-3, 0, 2], [3, 2, 8]]], body)).toEqual([[0, 1, 1], [0, 3, 2], [0, 3, 3], [0, 3, 4]])
    expect(press([[[-3, 0.5, 2], [3, 1.2, 3]]], body)).toEqual([[0, 1, 1], [0, 2, 2], [0, 2, 3], [0, 1, 4]])
  })
})
