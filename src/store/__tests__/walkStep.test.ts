/**
 * walkStep.test.ts - WALK's automatic step-up and step-down (store/walkStep.ts),
 * away from the walk store: both Maze Kit stairs (the grand stair, 53
 * degrees, and the aqueduct cascade's, about 58) take one press per gibson
 * up and down with no other key; a riser of 1 or 2 climbs and one of 3 does
 * not; a ceiling or a lintel holds the lift; a rail with nothing beyond it
 * holds you; a shard without collision is never climbed, stood on or
 * stepped down onto; step-down settles only onto a collision floor, only 1
 * or 2 down, and only from one; all of that only under GRAVITY: with it
 * off you fly and keep your height (no settle, no hole, no climb; walls and
 * floors still hold); and everything else (up and down, floating, a press
 * past a tile, a flat floor) is the plain stepLimit.
 * Then a random walk among closed boxes that never ends inside one.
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

import { fromPayload, newShard, type ShardModel, type ShardPayload } from 'sno-core/shards'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import type { AxisName, Position } from '../../lib/space'
import { clearWalls, stepLimit, type WallItem } from '../walkWalls'
import { STEP_UP_MAX, liftMost, setLiftCap, setStepUpMax, standing, stepUpMax, walkStep } from '../walkStep'
import hallStairs from '../fixtures/maze-kit-basilica-hall-stairs.json'
import aqCascade from '../fixtures/maze-kit-basilica-civic-aq-cascade.json'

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

/** A floor whose top is at y 0, 20 across, and the walker's line along +z at x 0, standing at y 1. */
const FLOOR: [V3, V3] = [[-10, -1, -10], [10, 0, 10]]

beforeEach(() => clearWalls())

/** A press under GRAVITY: the step-up and step-down are gravity's. */
const walkStepG = (from: Position, axis: AxisName, dir: 1 | -1, length: bigint, items: readonly WallItem[]) => walkStep(from, axis, dir, length, items, true)

describe('a riser', () => {
  /** The floor, and a riser `h` high from z 2 on. */
  const riser = (h: number, c: Constrain = 'all', floor: Constrain = 'all'): WallItem[] => [
    item(boxes('Floor', floor, [FLOOR])),
    item(boxes(`Riser ${h}`, c, [[[-10, 0, 2], [10, h, 10]]])),
  ]

  it('of 1 or 2 is climbed by one press: you land on top of it, standing', () => {
    for (const h of [1, 2, 0.5, 1.5]) {
      clearWalls()
      const items = riser(h)
      const from = rel(0, 1, 1)
      expect(standing(from, items)).toBe(true)
      const s = walkStepG(from, 'z', 1, 1n, items)
      expect(s.by).toBeNull()
      expect(off(s.to)[2]).toBe(2)
      // A riser under your line is walked onto; one whose top is at your line or
      // up to 1 above it is lifted over by 1, one up to 2 above it by 2.
      expect(off(s.to)[1]).toBe(h < 1 ? 1 : h < 2 ? 2 : 3)
      expect(standing(s.to, items)).toBe(true)
      expect(off(s.to)[1]).toBeGreaterThan(h)
    }
  })

  it('held to one block (caught by Mossweave, store/mossCaught.ts): a riser of 1 is still climbed, one of 2 is a wall that stops you', () => {
    setStepUpMax(1n)
    try {
      for (const h of [0.5, 1, 1.5]) {
        clearWalls()
        const items = riser(h)
        const s = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
        expect(s.by).toBeNull()
        expect(off(s.to)).toEqual([0, h < 1 ? 1 : 2, 2])
      }
      for (const h of [2]) {
        clearWalls()
        const items = riser(h)
        const s = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
        expect(s.to).toEqual(rel(0, 1, 1))
        expect(s.by?.shard.name).toBe(`Riser ${h}`)
      }
    } finally {
      setStepUpMax(null)
    }
    expect(stepUpMax()).toBe(STEP_UP_MAX)
    clearWalls()
    expect(off(walkStepG(rel(0, 1, 1), 'z', 1, 1n, riser(2)).to)[1]).toBe(3)
  })

  it('row 11: a riser that says so is lifted no higher than it says, there and only there (Mossweave two high is a wall: store/mossCaught.ts)', () => {
    const asked: Array<[number, number, number, string, number]> = []
    // Capped to one block where the step is from x 0 or more; the walk's own to the left of it.
    setLiftCap((at, axis, dir) => { asked.push([...off(at), axis, dir]); return off(at)[0] >= 0 ? 1n : null })
    try {
      const items = riser(2)
      const held = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
      expect(held.to).toEqual(rel(0, 1, 1))
      expect(held.by?.shard.name).toBe('Riser 2')
      expect(asked).toContainEqual([0, 1, 1, 'z', 1])
      expect(liftMost(rel(0, 1, 1), 'z', 1, { axis: 'y', dir: -1 })).toBe(1n)
      // One block high is still a step there.
      clearWalls()
      expect(off(walkStepG(rel(0, 1, 1), 'z', 1, 1n, riser(1)).to)).toEqual([0, 2, 2])
      // Where the riser says nothing, the walk's own stair climbs two.
      clearWalls()
      expect(off(walkStepG(rel(-3, 1, 1), 'z', 1, 1n, riser(2)).to)).toEqual([-3, 3, 2])
      // Never more than the walk's own stair, whatever a riser says; never under none.
      setLiftCap(() => 5n)
      expect(liftMost(rel(0, 1, 1), 'z', 1, { axis: 'y', dir: -1 })).toBe(STEP_UP_MAX)
      setLiftCap(() => -1n)
      expect(liftMost(rel(0, 1, 1), 'z', 1, { axis: 'y', dir: -1 })).toBe(0n)
    } finally {
      setLiftCap(null)
    }
    clearWalls()
    expect(off(walkStepG(rel(0, 1, 1), 'z', 1, 1n, riser(2)).to)[1]).toBe(3)
  })

  it('of 3 or more is not: the press stops short and names the riser', () => {
    for (const h of [3, 4, 8]) {
      clearWalls()
      const items = riser(h)
      const s = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
      expect(s.to).toEqual(rel(0, 1, 1))
      expect(s.by?.shard.name).toBe(`Riser ${h}`)
    }
  })

  it('without collision is passed through as before, and is never stood on', () => {
    const items = riser(2, 'off')
    const s = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
    expect(s).toEqual({ to: rel(0, 1, 2), by: null })
    // A see-through riser set to OPAQUE: the same.
    clearWalls()
    const glass = [item(boxes('Floor', 'all', [FLOOR])), item(boxes('Glass', 'opaque', [[[-10, 0, 2], [10, 2, 10]]], { opacity: 50 }))]
    expect(walkStepG(rel(0, 1, 1), 'z', 1, 1n, glass)).toEqual({ to: rel(0, 1, 2), by: null })
  })

  it('is never climbed off a floor without collision: you are not standing, so the step is the plain one', () => {
    const items = riser(1, 'all', 'off')
    expect(standing(rel(0, 1, 1), items)).toBe(false)
    const s = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
    expect(s.to).toEqual(rel(0, 1, 1))
    expect(s.by?.shard.name).toBe('Riser 1')
  })

  it('is never climbed while you float: only standing climbs', () => {
    const items = riser(1)
    // 3 above the floor: not standing.
    const from = rel(0, 3, 1)
    expect(standing(from, items)).toBe(false)
    // The riser's top is below the walker's line: the plain step goes on.
    expect(walkStepG(from, 'z', 1, 1n, items)).toEqual({ ...stepOf(from, 'z', 1, 1n, items) })
  })
})

describe('a ceiling', () => {
  it('right over you holds the lift', () => {
    const items = [item(boxes('Floor', 'all', [FLOOR])), item(boxes('Riser', 'all', [[[-10, 0, 2], [10, 1, 10]]])), item(boxes('Ceiling', 'all', [[[-10, 2, -10], [10, 3, 10]]]))]
    const s = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
    expect(s.to).toEqual(rel(0, 1, 1))
    expect(s.by?.shard.name).toBe('Riser')
  })

  it('over the riser at the lifted heights (a lintel) holds it too: you never climb into it', () => {
    for (const bottom of [1.75, 2]) {
      clearWalls()
      const items = [item(boxes('Floor', 'all', [FLOOR])), item(boxes('Riser', 'all', [[[-10, 0, 2], [10, 1.5, 10]]])), item(boxes('Lintel', 'all', [[[-10, bottom, 2], [10, bottom + 2, 10]]]))]
      const s = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
      expect(s.to).toEqual(rel(0, 1, 1))
      expect(s.by?.shard.name).toBe('Riser')
    }
  })

  it('with room under it lets you climb, and you land under it, never in or past it', () => {
    const items = [item(boxes('Floor', 'all', [FLOOR])), item(boxes('Riser', 'all', [[[-10, 0, 2], [10, 2, 10]]])), item(boxes('Ceiling', 'all', [[[-10, 3.5, -10], [10, 4.5, 10]]]))]
    const s = walkStepG(rel(0, 1, 1), 'z', 1, 1n, items)
    expect(s.by).toBeNull()
    expect(off(s.to)).toEqual([0, 3, 2])
  })
})

describe('a rail', () => {
  it('with nothing to stand on beyond it holds you: no climbing into the air', () => {
    const items = [item(boxes('Floor', 'all', [[[-10, -1, -10], [10, 0, 2.5]]])), item(boxes('Rail', 'all', [[[-10, 0, 2.2], [10, 1, 2.4]]]))]
    const s = walkStepG(rel(0, 1, 2), 'z', 1, 1n, items)
    expect(s.to).toEqual(rel(0, 1, 2))
    expect(s.by?.shard.name).toBe('Rail')
  })

  it('too thin to stand on holds you even with floor beyond it', () => {
    const items = [item(boxes('Floor', 'all', [FLOOR])), item(boxes('Rail', 'all', [[[-10, 0, 2.2], [10, 1, 2.4]]]))]
    expect(walkStepG(rel(0, 1, 2), 'z', 1, 1n, items).to).toEqual(rel(0, 1, 2))
  })
})

describe('step-down', () => {
  /** The upper floor (top y 0) to z 2, a lower one `d` down from there. */
  const ledge = (d: number, lower: Constrain = 'all'): WallItem[] => [
    item(boxes('Upper', 'all', [[[-10, -1, -10], [10, 0, 2]]])),
    item(boxes('Lower', lower, [[[-10, -d - 1, 2], [10, -d, 10]]])),
  ]

  it('settles onto a collision floor 1 or 2 down, standing', () => {
    for (const d of [1, 2, 0.5, 1.75]) {
      clearWalls()
      const items = ledge(d)
      const s = walkStepG(rel(0, 1, 2), 'z', 1, 1n, items)
      expect(off(s.to)[2]).toBe(3)
      expect(off(s.to)[1]).toBe(1 - Math.ceil(d))
      expect(standing(s.to, items)).toBe(true)
    }
  })

  it('does not settle 3 down, or onto a floor without collision: you stay at your height', () => {
    for (const items of [ledge(3), ledge(1, 'off')]) {
      clearWalls()
      expect(walkStepG(rel(0, 1, 2), 'z', 1, 1n, items)).toEqual({ to: rel(0, 1, 3), by: null })
    }
  })

  it('does not settle when you were not standing', () => {
    const items = ledge(1)
    // 2 above the upper floor: floating. Over the lower floor, 3 above it.
    expect(walkStepG(rel(0, 2, 2), 'z', 1, 1n, items)).toEqual({ to: rel(0, 2, 3), by: null })
    // 1.5 over a floor that is not a shard's at all: nothing to settle onto.
    clearWalls()
    expect(walkStepG(rel(0, 1, 2), 'z', 1, 1n, [])).toEqual({ to: rel(0, 1, 3), by: null })
  })
})

describe('gravity off: you fly, and keep your height (arkinox, 2026-11-28: "I seem to stick to them and I fall into holes, even though gravity is off")', () => {
  const ledge = (d: number): WallItem[] => [
    item(boxes('Upper', 'all', [[[-10, -1, -10], [10, 0, 2]]])),
    item(boxes('Lower', 'all', [[[-10, -d - 1, 2], [10, -d, 10]]])),
  ]

  it('hovering a gibson over a floor, a level press keeps the height: no snap', () => {
    const items = [item(boxes('Floor', 'all', [FLOOR]))]
    for (const from of [rel(0, 1, 0), rel(0, 2, 0), rel(0, 3, 0)]) {
      for (const len of [1n, 2n, 4n, 16n]) {
        const s = walkStep(from, 'z', 1, len, items)
        expect(s).toEqual({ to: { ...from, z: from.z + len }, by: null })
        expect(walkStep(from, 'x', -1, len, items).to.y).toBe(from.y)
      }
    }
  })

  it('over a hole 1 or 2 deep, no descent: you stay at your height', () => {
    for (const d of [1, 2, 0.5, 1.75]) {
      clearWalls()
      const items = ledge(d)
      expect(standing(rel(0, 1, 2), items)).toBe(true)
      // Under gravity this settles (step-down, above); with it off it does not.
      expect(off(walkStepG(rel(0, 1, 2), 'z', 1, 1n, items).to)[1]).toBe(1 - Math.ceil(d))
      for (const len of [1n, 4n, 8n]) {
        expect(walkStep(rel(0, 1, 2), 'z', 1, len, items)).toEqual({ to: rel(0, 1, 2 + Number(len)), by: null })
      }
    }
  })

  it('a riser of 1 or 2 in the way is not climbed: it holds you at its face, named, and Up takes you over it', () => {
    for (const h of [1, 2, 1.5]) {
      clearWalls()
      const items = [item(boxes('Floor', 'all', [FLOOR])), item(boxes(`Riser ${h}`, 'all', [[[-10, 0, 2], [10, h, 10]]]))]
      // Under gravity this climbs (a riser, above).
      expect(walkStepG(rel(0, 1, 1), 'z', 1, 1n, items).by).toBeNull()
      const s = walkStep(rel(0, 1, 1), 'z', 1, 1n, items)
      expect(s.to).toEqual(rel(0, 1, 1))
      expect(s.by?.shard.name).toBe(`Riser ${h}`)
      // Up by enough to clear it, then the same press goes over it at that height.
      const lift = Math.ceil(h + 1e-9)
      const up = walkStep(rel(0, 1, 1), 'y', 1, BigInt(lift), items)
      expect(up.to).toEqual(rel(0, 1 + lift, 1))
      expect(walkStep(up.to, 'z', 1, 1n, items)).toEqual({ to: rel(0, 1 + lift, 2), by: null })
    }
  })

  it('a riser under your line is passed over at your height, never stood on', () => {
    const items = [item(boxes('Floor', 'all', [FLOOR])), item(boxes('Low', 'all', [[[-10, 0, 2], [10, 0.5, 10]]]))]
    expect(walkStep(rel(0, 1, 1), 'z', 1, 4n, items)).toEqual({ to: rel(0, 1, 5), by: null })
  })

  it('walls and floors still hold: a level press stops at a wall, a press down stops on the floor', () => {
    const items = [item(boxes('Floor', 'all', [FLOOR])), item(boxes('Wall', 'all', [[[-10, 0, 4.5], [10, 9, 5]]]))]
    const s = walkStep(rel(0, 3, 0), 'z', 1, 8n, items)
    expect(s).toEqual(stepOf(rel(0, 3, 0), 'z', 1, 8n, items))
    expect(s.to.y).toBe(rel(0, 3, 0).y)
    expect(off(s.to)[2]).toBeLessThan(4.5)
    expect(s.by?.shard.name).toBe('Wall')
    const fall = walkStep(rel(0, 4, 0), 'y', -1, 16n, items)
    expect(fall.to).toEqual(rel(0, 1, 0))
    expect(fall.by?.shard.name).toBe('Floor')
  })

  it('a random level walk among blocks never changes height and never ends inside one', () => {
    let seed = 0xf1a7
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000 }
    const q = (lo: number, hi: number): number => Math.floor(lo + rnd() * (hi - lo)) + [0.25, 0.5, 0.75][Math.floor(rnd() * 3)]
    const list: Array<[V3, V3]> = [[[-12.25, -1.5, -12.25], [12.25, -0.25, 12.25]]]
    for (let b = 0; b < 40; b++) {
      const lo: V3 = [q(-12, 10), -0.5, q(-12, 10)]
      list.push([lo, [lo[0] + q(0, 3) + 0.25, q(0, 4), lo[2] + q(0, 3) + 0.25]])
    }
    const items = [item(boxes('Maze', 'all', list))]
    const inside = (p: Position): boolean => {
      const [x, y, z] = off(p)
      return list.some(([lo, hi]) => x > lo[0] && x < hi[0] && y > lo[1] && y < hi[1] && z > lo[2] && z < hi[2])
    }
    let at = rel(0, 0, 0)
    for (let t = 0; t < 50 && inside(at); t++) at = rel(Math.floor(rnd() * 20) - 10, Math.floor(rnd() * 4), Math.floor(rnd() * 20) - 10)
    expect(inside(at)).toBe(false)
    let held = 0
    for (let k = 0; k < 600; k++) {
      const axis: AxisName = rnd() < 0.5 ? 'x' : 'z'
      const dir: 1 | -1 = rnd() < 0.5 ? 1 : -1
      const len = [1n, 1n, 2n, 4n][Math.floor(rnd() * 4)]
      const s = walkStep(at, axis, dir, len, items)
      expect(s.to.y).toBe(at.y)
      expect(inside(s.to)).toBe(false)
      if (s.by) held++
      at = s.to
    }
    // The walk did meet blocks.
    expect(held).toBeGreaterThan(20)
  })
})

/** The plain step: what WALK did before step-up. */
function stepOf(from: Position, axis: AxisName, dir: 1 | -1, length: bigint, items: WallItem[]): { to: Position; by: WallItem | null; unseen?: boolean } {
  const w = stepLimit(from, axis, dir, length, items)
  // With what the walls said of the face that stopped it, as walkStep carries it.
  return { to: { ...from, [axis]: from[axis] + BigInt(dir) * w.reach }, by: w.by, ...(w.by && w.unseen !== undefined ? { unseen: w.unseen } : {}) }
}

describe('everything else is the plain step', () => {
  it('up and down, off a floor, past a tile, and on a flat floor, it is exactly stepLimit', () => {
    const items = [item(boxes('Floor', 'all', [FLOOR])), item(boxes('Wall', 'all', [[[-10, 0, 4.5], [10, 9, 5]]])), item(boxes('Ceiling', 'all', [[[-10, 6, -10], [10, 7, 10]]]))]
    const cases: Array<[Position, AxisName, 1 | -1, bigint]> = [
      [rel(0, 1, 0), 'y', 1, 1n], [rel(0, 1, 0), 'y', 1, 8n], [rel(0, 3, 0), 'y', -1, 4n],
      [rel(0, 3, 0), 'z', 1, 1n], [rel(0, 3, 0), 'z', 1, 8n], [rel(0, 1, 0), 'z', 1, 32n], [rel(0, 1, 0), 'x', -1, 64n],
      [rel(0, 1, 0), 'z', 1, 1n], [rel(0, 1, 0), 'z', 1, 2n], [rel(0, 1, 0), 'z', 1, 16n], [rel(0, 1, 0), 'x', 1, 8n], [rel(0, 1, 0), 'z', -1, 16n],
    ]
    for (const [from, axis, dir, length] of cases) {
      expect(walkStep(from, axis, dir, length, items)).toEqual(stepOf(from, axis, dir, length, items))
    }
  })
})

/** A kit piece read as the workshop imports it. */
const kit = (payload: unknown): ShardModel => fromPayload(payload as ShardPayload, 'x')!

/**
 * The two Maze Kit stairs, from the walker's line: the grand stair climbs
 * along -z at x 0 from its foot doorway (y -7, standing on the floor at -8,
 * z 8) to its head (y 9, z -8); the cascade's stair runs along +x's wall at x
 * 5, along +z, from the lower floor (z -7) to the platform (y 9, z 7).
 */
const STAIRS = [
  { name: 'grand stair', shard: () => kit(hallStairs), x: 0, dir: -1 as const, foot: -7, head: 9, z0: 8, z1: -8 },
  { name: 'aqueduct cascade', shard: () => kit(aqCascade), x: 5, dir: 1 as const, foot: -7, head: 9, z0: -7, z1: 7 },
]

describe('the Maze Kit stairs', () => {
  for (const st of STAIRS) {
    it(`${st.name}: up and down, one press per gibson, the same key every time`, () => {
      const items = [item(st.shard())]
      expect(st.shard().extra?.constrain ?? (st.shard() as { constrain?: string }).constrain).toBe('all')
      for (const [y0, y1, z0, z1] of [[st.foot, st.head, st.z0, st.z1], [st.head, st.foot, st.z1, st.z0]]) {
        let at = rel(st.x, y0, z0)
        expect(standing(at, items)).toBe(true)
        const dir = (z1 > z0 ? 1 : -1) as 1 | -1
        const presses = Math.abs(z1 - z0)
        for (let k = 0; k < presses; k++) {
          const s = walkStepG(at, 'z', dir, 1n, items)
          // Every press goes one gibson along, rising or falling at most 2.
          expect(s.by).toBeNull()
          expect(Number(s.to.z - at.z)).toBe(dir)
          expect(Math.abs(Number(s.to.y - at.y))).toBeLessThanOrEqual(2)
          expect(standing(s.to, items)).toBe(true)
          at = s.to
        }
        expect(off(at)).toEqual([st.x, y1, z1])
      }
    })

    it(`${st.name}: a press of 2, 4 or 16 gibsons climbs it too, never stopping at the foot`, () => {
      const items = [item(st.shard())]
      for (const len of [2n, 4n, 16n]) {
        let at = rel(st.x, st.foot, st.z0)
        const dir = (st.z1 > st.z0 ? 1 : -1) as 1 | -1
        for (let k = 0; k < 16 && off(at)[2] !== st.z1; k++) at = walkStepG(at, 'z', dir, len, items).to
        expect(off(at)).toEqual([st.x, st.head, st.z1])
      }
    })

    it(`${st.name}: without collision, the stair is walked straight through`, () => {
      const items = [item(withConstrain(st.shard(), 'off'))]
      const from = rel(st.x, st.foot, st.z0)
      const dir = (st.z1 > st.z0 ? 1 : -1) as 1 | -1
      const s = walkStepG(from, 'z', dir, 4n, items)
      expect(s).toEqual({ to: { ...from, z: from.z + BigInt(dir) * 4n }, by: null })
    })
  }
})

describe('never into geometry', () => {
  it('a random walk among closed boxes never ends inside one', () => {
    // A seeded generator, so a failure repeats.
    let seed = 0x5eed
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000 }
    // Box sides on quarter gibsons, never on the whole gibsons a walker stands on.
    const q = (lo: number, hi: number): number => Math.floor(lo + rnd() * (hi - lo)) + [0.25, 0.5, 0.75][Math.floor(rnd() * 3)]
    let total = 0
    for (let world = 0; world < 6; world++) {
      clearWalls()
      // A floor with tall walls round it, so the walk stays among the blocks.
      const list: Array<[V3, V3]> = [
        [[-12.25, -1.5, -12.25], [12.25, -0.25, 12.25]],
        [[-13.25, -1.5, -13.25], [-12.25, 12.25, 13.25]], [[12.25, -1.5, -13.25], [13.25, 12.25, 13.25]],
        [[-12.25, -1.5, -13.25], [12.25, 12.25, -12.25]], [[-12.25, -1.5, 12.25], [12.25, 12.25, 13.25]],
      ]
      // Blocks standing on the floor, from a quarter gibson to 4 high (some
      // climbable, some walls), and slabs floating over them (ceilings, lintels).
      for (let b = 0; b < 40; b++) {
        const lo: V3 = [q(-12, 10), -0.5, q(-12, 10)]
        list.push([lo, [lo[0] + q(0, 3) + 0.25, q(0, 4), lo[2] + q(0, 3) + 0.25]])
      }
      for (let b = 0; b < 12; b++) {
        const lo: V3 = [q(-12, 10), q(1, 6), q(-12, 10)]
        list.push([lo, [lo[0] + q(0, 4) + 0.25, lo[1] + q(0, 2) + 0.25, lo[2] + q(0, 4) + 0.25]])
      }
      const items = [item(boxes('Maze', 'all', list))]
      const inside = (p: Position): boolean => {
        const [x, y, z] = off(p)
        return list.some(([lo, hi]) => x > lo[0] && x < hi[0] && y > lo[1] && y < hi[1] && z > lo[2] && z < hi[2])
      }
      let at = rel(0, 0, 0)
      for (let t = 0; t < 50 && inside(at); t++) at = rel(Math.floor(rnd() * 20) - 10, Math.floor(rnd() * 8), Math.floor(rnd() * 20) - 10)
      if (inside(at)) continue
      // Mostly level presses, a hop up now and then, and a long press down
      // that lands you back on whatever is under you.
      const moves: Array<[AxisName, 1 | -1, bigint | null]> = [['x', 1, null], ['x', -1, null], ['z', 1, null], ['z', -1, null], ['z', 1, null], ['x', 1, null], ['x', -1, null], ['z', -1, null], ['y', 1, 1n], ['y', -1, 16n]]
      let climbs = 0
      for (let k = 0; k < 600; k++) {
        const [axis, dir, fixed] = moves[Math.floor(rnd() * moves.length)]
        const len = fixed ?? [1n, 1n, 1n, 2n, 4n][Math.floor(rnd() * 5)]
        const s = walkStepG(at, axis, dir, len, items)
        if (s.to.y > at.y && axis !== 'y') climbs++
        expect(inside(s.to)).toBe(false)
        // Along the press no further than it asked; up or down no more than 2 a gibson.
        expect((s.to[axis] - at[axis]) * BigInt(dir)).toBeLessThanOrEqual(len)
        if (axis !== 'y') expect(Math.abs(Number(s.to.y - at.y))).toBeLessThanOrEqual(2 * Number(len))
        else expect(s.to.x === at.x && s.to.z === at.z).toBe(true)
        at = s.to
      }
      total += climbs
    }
    // The walks did meet risers to climb.
    expect(total).toBeGreaterThan(50)
  })
})

describe('the stop says whether the face it met can be seen (store/wallHint.ts)', () => {
  it('carried with the stop that names the wall, from stepLimit through walkStep', () => {
    clearWalls()
    const floor = item(boxes('Floor', 'all', [FLOOR]))
    const pane = item(boxes('Pane', 'all', [[[-10, 0, 2], [10, 8, 3]]], { opacity: 0 }))
    const items = [floor, pane]
    const wall = stepLimit(rel(0, 1, 1), 'z', 1, 4n, items)
    expect(wall.by?.shard.name).toBe('Pane')
    expect(wall.unseen).toBe(true)
    const s = walkStep(rel(0, 1, 1), 'z', 1, 1n, items)
    expect(s.by?.shard.name).toBe('Pane')
    expect(s.unseen).toBe(true)
    // A later probe (standing on the visible floor) cannot change what this stop said.
    expect(standing(rel(0, 1, 1), items)).toBe(true)
    expect(s.unseen).toBe(true)
    clearWalls()
    const seen = walkStep(rel(0, 1, 1), 'z', 1, 1n, [floor, item(boxes('Wall', 'all', [[[-10, 0, 2], [10, 8, 3]]]))])
    expect(seen.unseen).toBe(false)
  })
})
