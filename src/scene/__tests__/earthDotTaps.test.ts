/**
 * earthDotTaps.test.ts: who takes a tap among Earth's hyperjump dots (owner item 13, ruled 2026-12-10).
 *
 * - While the dots crowd the open globe (closer than 14 px on screen) they take no tap, finger or mouse, so the tap
 *   reaches the globe and picks the place, as it did before #1195. Spread out, a mouse takes a dot only within 3 px
 *   of its edge (review of #1216), not Points' own 0.35 cells.
 * - In the sphere of interest a dot takes a finger across 44 px.
 * - A tiny planet's thinned dots are only the ones drawn: a dot past the draw range takes nothing.
 * - A star, a coin or a message under the same tap has it over a dot.
 *
 * Real Points, a real camera and three's own raycaster; no renderer.
 */
import { describe, expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Object3D, PerspectiveCamera, Points, Raycaster, Vector2, type Intersection } from 'three'
import { PICK_MIN_PX, fingerPick, opensUnderTap, type Globe } from '../StopField'
import { BLOCKS_TAPS } from '../TapOccluder'
import type { TapJudge } from '../TapTarget'
import { SPHERE_FINGER_REACH_PX, TAP_SPACING_MIN_PX, earthDotSpacingPx, earthDotsStandDown, landfallFingerReachPx, landfallMouseReachPx } from '../../lib/hyperspace/earthDots'

const SIZE = 800

function camera(z: number): PerspectiveCamera {
  const cam = new PerspectiveCamera(55, 1, 0.1, 1e7)
  cam.position.set(0, 0, z)
  cam.lookAt(0, 0, 0)
  cam.updateMatrixWorld()
  return cam
}

/** A ray through the pixel `px` CSS pixels right of the middle of an 800 px canvas, from `away` along z. */
function rayAt(away: number, px: number): Raycaster {
  const ray = new Raycaster()
  ray.params.Points.threshold = 0.35
  ray.setFromCamera(new Vector2((px / SIZE) * 2, 0), camera(away))
  return ray
}

/** Dots at `at`, drawn up to `drawn` of them (all by default). */
function dots(at: number[], drawn = Infinity): Points {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(at, 3))
  geometry.setDrawRange(0, drawn)
  const p = new Points(geometry)
  p.updateMatrixWorld()
  return p
}

function hits(points: Points, ray: Raycaster, finger: boolean, reach: number, standDown = false, mouseReach?: number): Intersection[] {
  const out: Intersection[] = []
  fingerPick(SIZE, () => finger, () => null, () => reach, () => standDown, mouseReach === undefined ? undefined : () => mouseReach).call(points, ray, out)
  return out
}

describe('Earth\'s dots and a finger', () => {
  it('crowded on the open globe, they take no tap, finger or mouse: the tap goes on to the globe', () => {
    // Phone, EARTH view at 2^52: 5,013 dots on a planet 140 px in radius are about 5 px apart.
    const spacing = earthDotSpacingPx(5013, 139.6)
    expect(spacing).toBeLessThan(TAP_SPACING_MIN_PX)
    const off = earthDotsStandDown(false, spacing)
    expect(off).toBe(true)
    // A finger or a mouse right on the dot takes nothing.
    expect(hits(dots([0, 0, 0]), rayAt(2000, 0), true, landfallFingerReachPx(false), off)).toHaveLength(0)
    expect(hits(dots([0, 0, 0]), rayAt(2000, 0), false, landfallFingerReachPx(false), off)).toHaveLength(0)
  })

  it('without a mouse reach (the ports), a mouse is as it was: Points\' own 0.35 units', () => {
    expect(hits(dots([0, 0, 0]), rayAt(2000, 0), false, 0)).toHaveLength(1)
    expect(hits(dots([0, 0, 0]), rayAt(2000, 10), false, 0)).toHaveLength(0)
  })

  it('spread out (a desktop at 2^52), a mouse takes a 3 px dot within 3 px of its edge and no farther', () => {
    const reach = landfallMouseReachPx(3)
    // Near: at 30 units a cell is about 26 px on an 800 px canvas, so Points' own 0.35 would take a click 9 px off.
    expect(hits(dots([0, 0, 0]), rayAt(30, 0), false, 0, false, reach)).toHaveLength(1)
    expect(hits(dots([0, 0, 0]), rayAt(30, 4), false, 0, false, reach)).toHaveLength(1)
    expect(hits(dots([0, 0, 0]), rayAt(30, 6), false, 0, false, reach)).toHaveLength(0)
    expect(hits(dots([0, 0, 0]), rayAt(30, 10), false, 0, false, reach)).toHaveLength(0)
    // Far: past Points' own threshold the reach is still 4.5 px on screen, not narrower.
    expect(hits(dots([0, 0, 0]), rayAt(2000, 4), false, 0, false, reach)).toHaveLength(1)
    // A finger is not narrowed by it.
    expect(hits(dots([0, 0, 0]), rayAt(30, 10), true, landfallFingerReachPx(false), false, reach)).toHaveLength(1)
  })

  it('spread out on the open globe (a desktop at 2^52), #1195\'s fingertip', () => {
    expect(earthDotsStandDown(false, earthDotSpacingPx(5013, 457))).toBe(false)
    const reach = landfallFingerReachPx(false)
    expect(reach).toBe(PICK_MIN_PX)
    expect(hits(dots([0, 0, 0]), rayAt(2000, 10), true, reach)).toHaveLength(1)
    expect(hits(dots([0, 0, 0]), rayAt(2000, 20), true, reach)).toHaveLength(0)
  })

  it('in the sphere of interest, a finger takes a dot across 44 px: 20 px off still takes it, 26 px does not', () => {
    expect(earthDotsStandDown(true, 5)).toBe(false)
    const reach = landfallFingerReachPx(true)
    expect(reach).toBe(SPHERE_FINGER_REACH_PX)
    expect(hits(dots([0, 0, 0]), rayAt(2000, 20), true, reach)).toHaveLength(1)
    expect(hits(dots([0, 0, 0]), rayAt(2000, 26), true, reach)).toHaveLength(0)
  })

  it('only dots drawn take a tap: one thinned out past the draw range takes nothing, by finger or mouse', () => {
    // Two dots; the planet draws only the first.
    const field = dots([500, 0, 0, 0, 0, 0], 1)
    expect(hits(field, rayAt(2000, 0), true, SPHERE_FINGER_REACH_PX)).toHaveLength(0)
    expect(hits(field, rayAt(2000, 0), false, 0)).toHaveLength(0)
    field.geometry.setDrawRange(0, 2)
    expect(hits(field, rayAt(2000, 0), true, SPHERE_FINGER_REACH_PX)).toHaveLength(1)
  })
})

describe('a star, a coin or a message has a tap it shares with a dot', () => {
  /** An object under the tap at `distance`, with a tap target's judge (claiming where its box was met) or none. */
  function under(distance: number, opts: { judge?: TapJudge | null; aimAt?: unknown; blocks?: boolean } = {}): Intersection {
    const o = new Object3D()
    if (opts.judge !== undefined) o.userData.tapJudge = opts.judge ?? (() => null)
    if (opts.aimAt) o.userData.aimAt = opts.aimAt
    if (opts.blocks) o.userData[BLOCKS_TAPS] = true
    return { object: o, distance, point: undefined as never } as unknown as Intersection
  }
  const claims: TapJudge = (_ray, d) => ({ distance: d, soft: false })
  const ray = rayAt(2000, 0).ray

  it('a star\'s target under the tap wins, nearer or farther than the dot', () => {
    expect(opensUnderTap([under(1990), under(1995, { judge: claims })], ray, null)).toBe(true)
    expect(opensUnderTap([under(1995, { judge: claims }), under(1999)], ray, null)).toBe(true)
  })

  it('nothing to open under it: the dot keeps the tap', () => {
    expect(opensUnderTap([under(1990)], ray, null)).toBe(false)
    // A target that lets the tap through (its judge claims nothing).
    expect(opensUnderTap([under(1990), under(1995, { judge: null })], ray, null)).toBe(false)
    // A shard is no such target (it aims the cursor; ViewTapLayer opensUnder).
    expect(opensUnderTap([under(1990), under(1995, { judge: claims, aimAt: () => null })], ray, null)).toBe(false)
  })

  it('not one the blocks hide, nor one behind the planet', () => {
    expect(opensUnderTap([under(1990), under(1992, { blocks: true }), under(1995, { judge: claims })], ray, null)).toBe(false)
    // A globe of radius 100 at the origin, the eye 2000 off: a star on its far side (2100 along the ray) is hidden.
    const globe: Globe = { centre: [0, 0, 0], radius: 100 }
    expect(opensUnderTap([under(1899), under(2100, { judge: claims })], ray, globe)).toBe(false)
    // One on the near crust is not.
    expect(opensUnderTap([under(1899), under(1899.5, { judge: claims })], ray, globe)).toBe(true)
  })
})
