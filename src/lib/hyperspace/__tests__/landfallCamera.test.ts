/**
 * What these prove (owner's queue item 44, 2026-12-17): a view of a point on
 * Earth's surface frames it from outside the planet, up from the ground at a
 * 3/4 lean, and every zoom from 2^56 down to 2^40 keeps the camera outside
 * the planet and looking at the point; the zoom clamp leaves a camera that is
 * already above the ground alone and raises one that is not; and anything
 * that is not a point on Earth's surface (a port, open dataspace, Earth's
 * centre) keeps the plain straight-on framing.
 */
import { describe, expect, it } from 'vitest'
import { earthInRender } from '../../../scene/Earth'
import { surfacePosition } from '../../earthSurface'
import { placeCentre, type Position, type ViewAxes } from '../../space'
import { alignedOrigin } from '../../../store/useCyberspace'
import { landfallXyz } from '../landfall'
import {
  GROUND_MIN_ELEVATION_DEG,
  LANDFALL_TILT_DEG,
  keepAboveGround,
  landfallOffset,
  reframeOffset,
  surfaceUp,
  toRender,
  type V3,
} from '../landfallCamera'

const CENTRE = 1n << 84n
/** The rig's straight-on start (scene/Scene.tsx START_DISTANCE). */
const START = 26
/** Block 1, the landfall the 2026-12-10 shots linked to (demo/script.ts LANDFALL_HASH). */
const BLOCK1 = landfallXyz('00000000839a8e6886ab5951d76f411475428afc90947ee320161bbf18eb6048')

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
/** Turned half round: block 1's landfall faces away from the viewer, as in the 2026-12-10 probe (14.8 cells from Earth's centre at 2^52). */
const BACK: ViewAxes = { right: { axis: 'x', dir: -1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const TURNED: ViewAxes = { right: { axis: 'z', dir: -1 }, up: { axis: 'x', dir: 1 }, out: { axis: 'y', dir: -1 } }

const PLACES: Array<[string, Position]> = [
  ['block 1', BLOCK1],
  ['Texas', surfacePosition(31.6, -98.8)],
  ['near the north pole', surfacePosition(89.5, 10)],
  ['south pole', surfacePosition(-90, 0)],
  ['equator, prime meridian', surfacePosition(0, 0)],
  ['equator, far side', surfacePosition(0, 180)],
  ['Tasmania', surfacePosition(-42, 147)],
]

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2])

/** The ground's radius at the point, in cells at the zoom: the landfall's own distance from Earth's centre. */
function groundCells(p: Position, scaleExp: number): number {
  const v = [p.x - CENTRE, p.y - CENTRE, p.z - CENTRE].map(Number)
  return Math.hypot(v[0], v[1], v[2]) / 2 ** scaleExp
}

/** A view of `p` at a zoom as the rig draws it: the target (the point's cell) and Earth's centre, render cells. */
function frame(p: Position, scaleExp: number, axes: ViewAxes): { target: V3; centre: V3; point: V3 } {
  const origin = alignedOrigin(p, scaleExp)
  const target = placeCentre(p, origin, scaleExp, axes)
  const earth = earthInRender(p, scaleExp, 0, axes)!
  // The point itself, continuous: Earth's centre plus the exact radial in cells.
  const v = [p.x - CENTRE, p.y - CENTRE, p.z - CENTRE].map((d) => Number(d) / 2 ** scaleExp) as V3
  const point = add(earth.centre, toRender(v, axes))
  return { target, centre: earth.centre, point }
}

/** Zoom one step at a time from 2^52 to `to`, as the rig does: the offset carried in cells, then the clamp. */
function zoomed(p: Position, axes: ViewAxes, start: V3, steps: number[], clamp = true): Array<{ s: number; camera: V3; target: V3; centre: V3; point: V3 }> {
  const up = toRender(surfaceUp({ position: p, plane: 0 })!, axes)
  let off = start
  return steps.map((s) => {
    const f = frame(p, s, axes)
    if (clamp) off = keepAboveGround(off, up, dot(sub(f.target, f.point), up))
    return { s, camera: add(f.target, off), ...f }
  })
}

const IN = [52, 51, 50, 49, 48, 47, 46, 45, 44, 43, 42, 41, 40]
const OUT = [52, 53, 54, 55, 56]

describe('landfall framing', () => {
  it('stands the camera up from the ground, leaned 3/4, at the distance asked', () => {
    for (const axes of [AXES, BACK, TURNED]) {
      for (const [name, p] of PLACES) {
        const up = toRender(surfaceUp({ position: p, plane: 0 })!, axes)
        const off = reframeOffset({ position: p, plane: 0 }, axes, START)
        expect(len(off), name).toBeCloseTo(START, 9)
        // The angle off straight overhead is the lean.
        expect((Math.acos(dot(off, up) / len(off)) * 180) / Math.PI, name).toBeCloseTo(LANDFALL_TILT_DEG, 6)
      }
    }
  })

  it('keeps the sky up on screen for a point facing the viewer', () => {
    // Facing the viewer: the camera leans down the screen, so it looks forward and down and the horizon is above.
    const off = landfallOffset([0, 0, 1], START)
    expect(off[1]).toBeLessThan(0)
    expect(off[2]).toBeGreaterThan(0)
    expect(off[0]).toBeCloseTo(0, 12)
    // Straight up the screen, it leans toward the viewer.
    const top = landfallOffset([0, 1, 0], START)
    expect(top[2]).toBeGreaterThan(0)
    expect(top[1]).toBeGreaterThan(0)
  })

  for (const [label, axes] of [['level', AXES], ['half round', BACK], ['turned', TURNED]] as const) {
    it(`is outside the planet and sees the point at every zoom from 2^56 to 2^40 (${label} axes)`, () => {
      for (const [name, p] of PLACES) {
        const start = reframeOffset({ position: p, plane: 0 }, axes, START)
        for (const v of [...zoomed(p, axes, start, IN), ...zoomed(p, axes, start, OUT)]) {
          const R = groundCells(p, v.s)
          const where = `${name} at 2^${v.s}`
          // Outside: farther from Earth's centre than the ground at the point, by a margin of cells.
          expect(len(sub(v.camera, v.centre)) - R, where).toBeGreaterThan(5)
          // Looking at the point: the target is the point's own cell...
          expect(len(sub(v.target, v.point)), where).toBeLessThan(1)
          // ...and it is in sight: the camera stands above the ground's tangent plane there, so the planet is not between them.
          const up = sub(v.point, v.centre)
          expect(dot(sub(v.camera, v.point), up) / len(up), where).toBeGreaterThan(5)
        }
      }
    })
  }

  it('fixes the 2026-12-10 case: straight on from block 1 at 2^52 ended inside the planet at 2^49', () => {
    // The old framing: 26 cells along the screen's out axis.
    const old: V3 = [0, 0, START]
    const before = zoomed(BLOCK1, BACK, old, [52, 51, 50, 49], false)
    // The probe's numbers: 14.8 cells from Earth's centre at 2^52, a radius of 12.2, the camera looking through the planet...
    expect(len(sub(before[0].camera, before[0].centre))).toBeCloseTo(14.8, 0)
    expect(dot(sub(before[0].camera, before[0].point), sub(before[0].point, before[0].centre))).toBeLessThan(0)
    // ...and inside it at 2^49 (72.9 cells from the centre, radius 97.2).
    const at49 = before[3]
    expect(len(sub(at49.camera, at49.centre))).toBeCloseTo(72.9, 0)
    expect(len(sub(at49.camera, at49.centre))).toBeLessThan(groundCells(BLOCK1, 49))
    // The same orbit with the clamp: above the ground at every step.
    for (const v of zoomed(BLOCK1, BACK, old, IN)) {
      expect(len(sub(v.camera, v.centre)) - groundCells(BLOCK1, v.s), `2^${v.s}`).toBeGreaterThan(5)
    }
  })
})

describe('the zoom clamp', () => {
  const up: V3 = [0, 1, 0]

  it('leaves a camera already above the ground exactly as it is', () => {
    for (const off of [[0, 26, 0], [10, 20, 3], [0, 26 * Math.sin((GROUND_MIN_ELEVATION_DEG + 0.01) * Math.PI / 180), 26 * Math.cos((GROUND_MIN_ELEVATION_DEG + 0.01) * Math.PI / 180)]] as V3[]) {
      expect(keepAboveGround(off, up)).toBe(off)
    }
  })

  it('raises one below the least elevation, keeping its distance and bearing', () => {
    for (const off of [[0, 0, 26], [5, -10, 20], [0, -26, 0.5], [-3, 1, -9]] as V3[]) {
      const kept = keepAboveGround(off, up)
      expect(len(kept)).toBeCloseTo(len(off), 9)
      expect((Math.asin(kept[1] / len(kept)) * 180) / Math.PI).toBeCloseTo(GROUND_MIN_ELEVATION_DEG, 6)
      // Same bearing round the point: the flat part points the same way.
      const a = Math.atan2(off[0], off[2])
      const b = Math.atan2(kept[0], kept[2])
      expect(b).toBeCloseTo(a, 9)
    }
  })

  it('straight below the ground, rises on the landfall framing side', () => {
    const kept = keepAboveGround([0, -26, 0], up)
    expect(len(kept)).toBeCloseTo(26, 9)
    expect(kept[1]).toBeGreaterThan(0)
    expect(kept[2]).toBeGreaterThan(0)
  })

  it('counts a target already up in the sky toward the clearance', () => {
    // Looking at a point 30 cells above the ground, a camera level with it is 30 cells up: nothing to fix.
    const off: V3 = [0, 0, 26]
    expect(keepAboveGround(off, up, 30)).toBe(off)
    // Looking at a point under the ground's plane, the camera rises further than the least elevation.
    const kept = keepAboveGround(off, up, -2)
    expect(kept[1]).toBeGreaterThan(26 * Math.sin(GROUND_MIN_ELEVATION_DEG * Math.PI / 180))
  })
})

describe('anything that is not a point on Earth keeps its framing', () => {
  it('a port, open dataspace and Earth\'s centre frame straight on, as before', () => {
    // Block 0's port coordinate (a merkle root read as a coordinate) lies in ideaspace.
    const port: Position = { x: 0x1234_5678_9abc_def0_1234n, y: 0x0fed_cba9_8765_4321_0fedn, z: 0x1111_2222_3333_4444_5555n }
    const cases: Array<{ position: Position; plane: 0 | 1 }> = [
      { position: port, plane: 1 },
      // Block 1's landfall point, but in ideaspace: no planet there.
      { position: BLOCK1, plane: 1 },
      { position: port, plane: 0 },
      { position: { x: CENTRE, y: CENTRE, z: CENTRE }, plane: 0 },
      // 100 km above the ground.
      { position: { ...BLOCK1, y: BLOCK1.y + 100_000n * (1n << 33n) }, plane: 0 },
    ]
    for (const focus of cases) {
      expect(surfaceUp(focus)).toBeNull()
      for (const axes of [AXES, BACK, TURNED]) expect(reframeOffset(focus, axes, START)).toEqual([0, 0, START])
    }
    expect(reframeOffset(null, AXES, START)).toEqual([0, 0, START])
  })
})
