/**
 * What these prove (owner's queue item 44, 2026-12-17): a view of a point on
 * Earth's surface frames it from outside the planet, up from the ground at a
 * 3/4 lean with the sky up on screen at every latitude and longitude (the
 * view turning first where it must), and every zoom from 2^56 down to 2^40
 * keeps the camera outside the planet and looking at the point; the zoom
 * clamp leaves an orbit outside the planet alone, however low, and raises
 * one only once it would be inside; and anything
 * that is not a point on Earth's surface (a port, open dataspace, Earth's
 * centre) keeps the plain straight-on framing.
 */
import { describe, expect, it } from 'vitest'
import { earthInRender } from '../../../scene/Earth'
import { surfacePosition } from '../../earthSurface'
import { Quaternion } from 'three'
import { canonicalQuaternion, pointCentre, rotateView, viewAxes, type Position, type ViewAxes } from '../../space'
import { alignedOrigin } from '../../../store/useCyberspace'
import { landfallXyz } from '../landfall'
import {
  GROUND_CLEARANCE_CELLS,
  GROUND_MIN_ELEVATION_DEG,
  LANDFALL_TILT_DEG,
  groundRadiusCells,
  keepAboveGround,
  SKY_MIN_DEG,
  skyTurns,
  zoomGroundClamp,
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

/** A view of `p` at a zoom as the rig draws it: the target (a focus frames its point, useCyberspace cursorOffset) and Earth's centre, render cells. */
function frame(p: Position, scaleExp: number, axes: ViewAxes): { target: V3; centre: V3; point: V3 } {
  const origin = alignedOrigin(p, scaleExp)
  const target = pointCentre(p, origin, scaleExp, axes)
  const earth = earthInRender(p, scaleExp, 0, axes)!
  // The point itself, continuous: Earth's centre plus the exact radial in cells.
  const v = [p.x - CENTRE, p.y - CENTRE, p.z - CENTRE].map((d) => Number(d) / 2 ** scaleExp) as V3
  const point = add(earth.centre, toRender(v, axes))
  return { target, centre: earth.centre, point }
}

/** Zoom one step at a time from where `steps` starts, as the rig does: the offset carried in cells, then the clamp. */
function zoomed(p: Position, axes: ViewAxes, start: V3, steps: number[], clamp = true): Array<{ s: number; camera: V3; target: V3; centre: V3; point: V3; raised: boolean }> {
  let off = start
  return steps.map((s) => {
    const f = frame(p, s, axes)
    const raised = clamp ? zoomGroundClamp(add(f.target, off), f.target, f.centre, groundRadiusCells(p, s)) : null
    if (raised) off = sub(raised, f.target)
    return { s, camera: add(f.target, off), ...f, raised: raised !== null }
  })
}

/** The rig's reframe onto a surface point from view `q`: the sky turns, then the framing in the turned view. */
function reframe(p: Position, q: Quaternion): { axes: ViewAxes; off: V3; turns: number } {
  const turns = skyTurns(surfaceUp({ position: p, plane: 0 })!, q)
  let v = q
  for (const d of turns) v = rotateView(v, d)
  const axes = viewAxes(v)
  return { axes, off: reframeOffset({ position: p, plane: 0 }, axes, START), turns: turns.length }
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
      expect(len(sub(v.camera, v.centre)) - groundCells(BLOCK1, v.s), `2^${v.s}`).toBeGreaterThan(GROUND_CLEARANCE_CELLS)
    }
  })
})

const VIEWS: Array<[string, Quaternion]> = [
  ['canonical', canonicalQuaternion()],
  ['half round', rotateView(rotateView(canonicalQuaternion(), 'left'), 'left')],
  ['turned up', rotateView(canonicalQuaternion(), 'up')],
  ['turned left', rotateView(canonicalQuaternion(), 'left')],
  ['upside down', rotateView(rotateView(canonicalQuaternion(), 'up'), 'up')],
]
const LONS = [-180, -120, -60, 0, 45, 90, 150]

describe('every latitude and longitude', () => {
  it('a stop link (the view turned where it must) frames from above with the sky up on screen, never looking along the camera\'s up, and stays outside at every zoom', () => {
    const Y: V3 = [0, 1, 0]
    for (const [viewName, q] of VIEWS) {
      for (let lat = -90; lat <= 90; lat += 5) {
        for (const lon of LONS) {
          const p = surfacePosition(lat, lon)
          const where = `${viewName} view, ${lat}, ${lon}`
          const { axes, off } = reframe(p, q)
          const f = frame(p, 52, axes)
          const camera = add(f.target, off)
          const up = sub(f.point, f.centre)
          const n: V3 = [up[0] / len(up), up[1] / len(up), up[2] / len(up)]
          // Outside the planet, and the point in sight above the ground's tangent plane.
          expect(len(sub(camera, f.centre)) - groundRadiusCells(p, 52), where).toBeGreaterThan(5)
          expect(dot(sub(camera, f.point), n), where).toBeGreaterThan(5)
          // The line of sight, and the screen's up as the camera (up = render +y) has it.
          const v: V3 = [-off[0] / len(off), -off[1] / len(off), -off[2] / len(off)]
          const along = dot(Y, v)
          // Never within 25 degrees of the camera's up or down.
          expect(Math.abs(along), where).toBeLessThan(Math.cos((25 * Math.PI) / 180))
          const u: V3 = [Y[0] - along * v[0], Y[1] - along * v[1], Y[2] - along * v[2]]
          // The sky (the radial out) points up the screen.
          expect(dot(n, u) / len(u), where).toBeGreaterThan(0.5)
          // And every zoom from there keeps the camera outside the planet.
          for (const z of [...zoomed(p, axes, off, IN), ...zoomed(p, axes, off, OUT)]) {
            expect(len(sub(z.camera, z.centre)) - groundRadiusCells(p, z.s), `${where} at 2^${z.s}`).toBeGreaterThan(GROUND_CLEARANCE_CELLS)
          }
        }
      }
    }
  })

  it('with no turn (Cyberspace TV, a block picked in the scene): outside, in sight, never looking along the camera\'s up, sky up wherever the radial is not low on screen', () => {
    const Y: V3 = [0, 1, 0]
    for (const [viewName, q] of VIEWS) {
      const axes = viewAxes(q)
      for (let lat = -90; lat <= 90; lat += 5) {
        for (const lon of LONS) {
          const p = surfacePosition(lat, lon)
          const where = `${viewName} view, ${lat}, ${lon}`
          const off = reframeOffset({ position: p, plane: 0 }, axes, START)
          const f = frame(p, 52, axes)
          const camera = add(f.target, off)
          const up = sub(f.point, f.centre)
          const n: V3 = [up[0] / len(up), up[1] / len(up), up[2] / len(up)]
          expect(len(sub(camera, f.centre)) - groundRadiusCells(p, 52), where).toBeGreaterThan(5)
          expect(dot(sub(camera, f.point), n), where).toBeGreaterThan(5)
          const v: V3 = [-off[0] / len(off), -off[1] / len(off), -off[2] / len(off)]
          const along = dot(Y, v)
          expect(Math.abs(along), where).toBeLessThan(Math.cos((25 * Math.PI) / 180))
          const u: V3 = [Y[0] - along * v[0], Y[1] - along * v[1], Y[2] - along * v[2]]
          if (n[1] >= Math.sin((SKY_MIN_DEG * Math.PI) / 180)) expect(dot(n, u) / len(u), where).toBeGreaterThan(0.5)
        }
      }
    }
  })

  it('turns the view only where the sky would be down: never for the north in the canonical view', () => {
    for (let lat = -15; lat <= 90; lat += 5) {
      for (const lon of LONS) expect(skyTurns(surfaceUp({ position: surfacePosition(lat, lon), plane: 0 })!, canonicalQuaternion()), `${lat}, ${lon}`).toEqual([])
    }
    // The far south does turn, by at most two steps.
    const turns = skyTurns(surfaceUp({ position: surfacePosition(-60, 30), plane: 0 })!, canonicalQuaternion())
    expect(turns.length).toBeGreaterThan(0)
    expect(turns.length).toBeLessThanOrEqual(2)
  })
})

describe('an orbit outside the planet keeps its angle through every zoom', () => {
  const TEXAS = surfacePosition(31.6, -98.8)
  const axes = viewAxes(canonicalQuaternion())
  const n = toRender(surfaceUp({ position: TEXAS, plane: 0 })!, axes)
  // A bearing along the ground.
  const flat = ((): V3 => { const t: V3 = [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]; const l = len(t); return [t[0] / l, t[1] / l, t[2] / l] })()

  /** An orbit `e` degrees over the ground at the start distance, or `height` cells over it along the ground. */
  const orbit = (e: number): V3 => {
    const r = (e * Math.PI) / 180
    return [(Math.cos(r) * flat[0] + Math.sin(r) * n[0]) * START, (Math.cos(r) * flat[1] + Math.sin(r) * n[1]) * START, (Math.cos(r) * flat[2] + Math.sin(r) * n[2]) * START]
  }
  for (const [name, low] of [
    ['2 degrees over the ground', orbit(2)],
    ['1 cell over the ground, looking along it', orbit((Math.asin(1 / START) * 180) / Math.PI)],
  ] as const) {
    it(`a deliberate low orbit, ${name}, is never touched from 2^52 to 2^40 or out to 2^56`, () => {
      for (const z of [...zoomed(TEXAS, axes, low, IN), ...zoomed(TEXAS, axes, low, OUT)]) {
        expect(z.raised, `2^${z.s}`).toBe(false)
        sub(z.camera, z.target).forEach((c, i) => expect(c, `2^${z.s}`).toBeCloseTo(low[i], 6))
      }
    })
  }

  it('a look from Earth\'s far side at 2^56 keeps its angle while it is outside, and rises only once it would be inside', () => {
    const below: V3 = [-n[0] * START, -n[1] * START, -n[2] * START]
    const run = zoomed(TEXAS, axes, below, [56, 55, 54, 53, 52, 51, 50, 49, 48, 44, 40])
    for (const z of run.filter((r) => r.s >= 53)) {
      expect(z.raised, `2^${z.s}`).toBe(false)
      sub(z.camera, z.target).forEach((c, i) => expect(c, `2^${z.s}`).toBeCloseTo(below[i], 6))
    }
    expect(run.some((r) => r.raised)).toBe(true)
    for (const z of run) expect(len(sub(z.camera, z.centre)) - groundRadiusCells(TEXAS, z.s), `2^${z.s}`).toBeGreaterThan(GROUND_CLEARANCE_CELLS)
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
