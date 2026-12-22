/**
 * compassGravity.test.ts - what the 3D compass shows of gravity (scene/compassGravity.ts; owner, 2026-12-18): the flow
 * only while you walk at your head with GRAVITY on, along the way gravity pulls you (the walk's own down, or away from
 * the walker's up while a well has turned it); a silver ball for each well that reaches you while the wells hold you,
 * placed as the compass places its arrows and its red dot.
 */
import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { BALL_LOCKED, BALLS_MAX, compassGravityFrom, flowFrameDue, FLOW_FPS, noCompassGravity, type CompassGravityIn } from '../compassGravity'
import { ballPlace, compassLocal, dotAt, sunInView } from '../Compass3D'
import { NOW, WellField, WellsSeen } from '../../lib/gravityWell/wellField'

const base = (over: Partial<CompassGravityIn> = {}): CompassGravityIn => ({
  walking: true, gravity: true, turned: false, up: [0, 1, 0], down: { axis: 'y', dir: -1 }, held: false, wells: null, locked: -1, ...over,
})
const arr = (v: ArrayLike<number>): number[] => [v[0], v[1], v[2]].map((x) => x + 0)

describe('the flow', () => {
  it('shows only walking at your head with GRAVITY on', () => {
    expect(compassGravityFrom(base(), noCompassGravity()).flow).toBe(true)
    expect(compassGravityFrom(base({ walking: false }), noCompassGravity()).flow).toBe(false)
    expect(compassGravityFrom(base({ gravity: false }), noCompassGravity()).flow).toBe(false)
  })
  it('goes the walk\'s own down, whichever axis it is on', () => {
    expect(arr(compassGravityFrom(base(), noCompassGravity()).dir)).toEqual([0, -1, 0])
    expect(arr(compassGravityFrom(base({ down: { axis: 'x', dir: 1 } }), noCompassGravity()).dir)).toEqual([1, 0, 0])
  })
  it('goes away from the walker\'s up while a well has turned it', () => {
    const g = compassGravityFrom(base({ turned: true, up: [0.6, -0.8, 0] }), noCompassGravity())
    expect(arr(g.dir)).toEqual([-0.6, 0.8, 0])
  })
})

/** A field of wells of `cores` at 1x, the anchor gibson at `ANCHOR`, each `[key, dx, dy, dz]` from it. */
const ANCHOR = { x: 3n << 12n, y: 2n << 12n, z: 7n << 12n }
function fieldOf(wells: Array<[string, number, number, number]>, cores = 4): WellField {
  const f = new WellField()
  f.set(wells.map(([key, dx, dy, dz]) => ({ key, at: { x: ANCHOR.x + 2000n + BigInt(dx), y: ANCHOR.y + 1000n + BigInt(dy), z: ANCHOR.z + 2000n + BigInt(dz) }, plane: 0 as const, cores, strength: 1 as const })), 0, true)
  f.setAnchor({ x: ANCHOR.x + 2000n, y: ANCHOR.y + 1000n, z: ANCHOR.z + 2000n })
  f.io[NOW] = 10_000
  return f
}
/** The balls for a walker at `p` in `f`, held, standing on slot `locked` (-1 none). */
function ballsFor(f: WellField, p: number[], locked = -1) {
  const seen = new WellsSeen(BALLS_MAX)
  f.reachingWells(Float64Array.from(p), 0, seen)
  return compassGravityFrom(base({ held: true, wells: seen, locked }), noCompassGravity())
}
/** The plain compass with the default view: right +X, up +Y, out +Z. */
const DIRS = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }
const NOWHERE = [NaN, NaN, NaN]

describe('the silver balls, one for each well that reaches you (owner, 2026-12-18)', () => {
  it('three wells reaching you: three balls, each toward its own well, on the matching side of the compass', () => {
    // Four cores (R 128) at +X, +Y and +Z of you, 10 gibsons off.
    const f = fieldOf([['x', 10, 0, 0], ['y', 0, 10, 0], ['z', 0, 0, 10]])
    const g = ballsFor(f, [0, 0, 0])
    expect(g.balls).toBe(3)
    const where = new Map<string, number[]>()
    for (let k = 0; k < g.balls; k++) {
      const at = [g.ballAt[3 * k], g.ballAt[3 * k + 1], g.ballAt[3 * k + 2]]
      const key = at[0] > 0 ? 'x' : at[1] > 0 ? 'y' : 'z'
      where.set(key, ballPlace(g, k, DIRS, false, NOWHERE, new Vector3()).toArray())
    }
    expect(where.get('x')![0]).toBeCloseTo(0.78, 6)
    expect(where.get('y')![1]).toBeCloseTo(0.78, 6)
    expect(where.get('z')![2]).toBeCloseTo(0.78, 6)
    for (const [, v] of where) expect(Math.hypot(...v)).toBeCloseTo(0.78, 6)
  })

  it('a well out of reach: no ball for it', () => {
    // A 1-core well (R 32) 40 gibsons off reaches nothing here; the 4-core one (R 128) 10 off does.
    const f = new WellField()
    const at = (dx: number, cores: number, key: string) => ({ key, at: { x: ANCHOR.x + 2000n + BigInt(dx), y: ANCHOR.y + 1000n, z: ANCHOR.z + 2000n }, plane: 0 as const, cores, strength: 1 as const })
    f.set([at(40, 1, 'far'), at(-10, 4, 'near')], 0, true)
    f.setAnchor({ x: ANCHOR.x + 2000n, y: ANCHOR.y + 1000n, z: ANCHOR.z + 2000n })
    f.io[NOW] = 10_000
    const g = ballsFor(f, [0, 0, 0])
    expect(g.balls).toBe(1)
    expect(g.ballDir[0]).toBeCloseTo(-1, 9)
  })

  it('as the arrows turn: the view turned so +Z is to the right, the +Z well\'s ball is to the right', () => {
    const f = fieldOf([['z', 0, 0, 10]])
    const g = ballsFor(f, [0, 0, 0])
    // localDir of a view whose right is +Z, up +Y, out -X.
    const turned = { x: new Vector3(0, 0, -1), y: new Vector3(0, 1, 0), z: new Vector3(1, 0, 0) }
    const v = ballPlace(g, 0, turned, false, NOWHERE, new Vector3())
    expect(v.x).toBeCloseTo(0.78, 6)
    expect(Math.abs(v.y) + Math.abs(v.z)).toBeLessThan(1e-9)
  })

  it('with the camera turned 90 degrees, the ball moves across the compass as the arrows do', () => {
    const f = fieldOf([['x', 10, 0, 0]])
    const g = ballsFor(f, [0, 0, 0])
    const p = ballPlace(g, 0, DIRS, false, NOWHERE, new Vector3())
    // Looking down -Z: +X is to the right. Turned 90 degrees left (yaw +90, looking down -X): +X is behind, toward the viewer.
    const ahead = sunInView(p, new Quaternion(), new Vector3())
    const yawed = sunInView(p, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2), new Vector3())
    const arrow = sunInView(DIRS.x.clone(), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2), new Vector3())
    expect(ahead.x).toBeCloseTo(0.78, 6)
    expect(yawed.x).toBeCloseTo(0, 6)
    expect(yawed.z).toBeCloseTo(0.78, 6)
    // Exactly where the X arrow's own direction went.
    expect(yawed.clone().normalize().distanceTo(arrow.normalize())).toBeLessThan(1e-9)
  })

  it('in TERRAIN\'s chunk cube: at the well\'s own place in your chunk, as the red dot is at yours, pulled in to the faces when outside', () => {
    const f = fieldOf([['x', 5, 0, 0], ['far', -20, 0, 0]])
    const g = ballsFor(f, [0, 0, 0])
    expect(g.balls).toBe(2)
    const here = [10, 16, 16]
    for (let k = 0; k < g.balls; k++) {
      const v = ballPlace(g, k, DIRS, true, here, new Vector3())
      const cell = g.ballAt[3 * k] > 0 ? [15, 16, 16] : [0, 16, 16]
      expect(v.distanceTo(dotAt(cell, DIRS, new Vector3()))).toBeLessThan(1e-9)
    }
  })

  it('a well outside the chunk shown, you at the face toward it: its ball is still clear of your dot', () => {
    const g = ballsFor(fieldOf([['x', 9, 0, 0]]), [0, 0, 0])
    for (const x of [28, 30, 31, 33]) {
      const here = [x, 16, 16]
      const off = ballPlace(g, 0, DIRS, true, here, new Vector3()).distanceTo(dotAt(here, DIRS, new Vector3()))
      expect(off).toBeGreaterThanOrEqual(dotAt([3, 0, 0], DIRS, new Vector3()).distanceTo(dotAt([0, 0, 0], DIRS, new Vector3())) - 1e-9)
    }
  })

  it('the strongest pull brightest; standing on a core, that well\'s ball the brightest of all, the others dimmer but shown', () => {
    const f = fieldOf([['a', 6, 0, 0], ['b', -14, 0, 0], ['c', 0, 18, 0]])
    const free = ballsFor(f, [0, 0, 0])
    expect(free.balls).toBe(3)
    // Nearest first, and the nearest pulls hardest here.
    expect(free.ballWeight[0]).toBe(1)
    expect(free.ballWeight[1]).toBeLessThan(1)
    expect(free.ballWeight[2]).toBeLessThan(free.ballWeight[1])
    // Standing on B's core (slot 1): B brightest, A and C dimmer, still shown.
    const locked = ballsFor(f, [0, 0, 0], 1)
    expect(locked.balls).toBe(3)
    let lockedAt = -1
    for (let k = 0; k < 3; k++) if (locked.ballLocked[k]) lockedAt = k
    expect(lockedAt).toBeGreaterThanOrEqual(0)
    for (let k = 0; k < 3; k++) if (k !== lockedAt) expect(locked.ballWeight[k]).toBeLessThan(locked.ballWeight[lockedAt])
    expect(locked.ballWeight[lockedAt]).toBe(BALL_LOCKED)
  })

  it('at most BALLS_MAX, the nearest; none without the flow, or when the wells do not hold you', () => {
    const many: Array<[string, number, number, number]> = []
    for (let i = 0; i < 12; i++) many.push([`w${i}`, 3 + i, 0, 0])
    const f = fieldOf(many, 8)
    const g = ballsFor(f, [0, 0, 0])
    expect(g.balls).toBe(BALLS_MAX)
    for (let k = 0; k < g.balls; k++) expect(g.ballAt[3 * k]).toBe(3 + k)
    const seen = new WellsSeen(BALLS_MAX)
    f.reachingWells(Float64Array.of(0, 0, 0), 0, seen)
    expect(compassGravityFrom(base({ held: false, wells: seen }), noCompassGravity()).balls).toBe(0)
    expect(compassGravityFrom(base({ gravity: false, held: true, wells: seen }), noCompassGravity()).balls).toBe(0)
    expect(compassGravityFrom(base({ walking: false, held: true, wells: seen }), noCompassGravity()).balls).toBe(0)
  })
})

describe('in the compass\'s frame', () => {
  it('turns a cyberspace direction as the arrows are turned', () => {
    // Right is -Z, up +Y, out +X.
    const dirs = { x: new Vector3(0, 0, 1), y: new Vector3(0, 1, 0), z: new Vector3(-1, 0, 0) }
    expect(compassLocal(dirs, [0, 0, 1], new Vector3()).toArray()).toEqual([-1, 0, 0])
    expect(compassLocal(dirs, [0, -1, 0], new Vector3()).toArray()).toEqual([0, -1, 0])
  })
})

describe('the flow\'s frames (review of #1345)', () => {
  it('about 15 a second, never while the page is hidden or the compass off screen', () => {
    expect(FLOW_FPS).toBe(15)
    let at = -Infinity
    let n = 0
    for (let t = 0; t <= 1000; t += 1000 / 60) if (flowFrameDue(t, at, false, true)) { at = t; n++ }
    expect(n).toBeGreaterThanOrEqual(14)
    expect(n).toBeLessThanOrEqual(16)
    expect(flowFrameDue(5000, 0, true, true)).toBe(false)
    expect(flowFrameDue(5000, 0, false, false)).toBe(false)
  })
})
