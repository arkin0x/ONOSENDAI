/**
 * earthPickHold.test.tsx - a block picked at Earth never zooms out (owner, 2026-12-13: "tapping on 3D compass > Earth
 * > a block, it will zoom way out when tapped. it zooms out too far. it shouldnt zoom out, if anything it should zoom
 * in a bit").
 *
 * The compass's EARTH (HyperspacePanel viewEarth: the planet's centre at 2^52, the camera 26 cells off), then a tap on
 * a landfall (selectStopInScene). Checked:
 *   - the zoom stays 2^52;
 *   - the orbit kept as it was (Scene's focus-glide before the fix) puts the camera the planet's radius farther from
 *     its centre: the zoom out, measured;
 *   - the hold (lib/hyperspace/planetHold.ts) keeps the camera as far from the planet's centre as it was: in for a
 *     block facing the camera or on the limb, out for one turned away, never inside the planet;
 *   - never nearer than the orbit's least (two cells), so a block one cell across is never passed, nor past its most.
 * The rig itself (a pick, a scrub to the far side, EARTH again, a dolly during the hold) is earthHoldRig.test.tsx.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})

import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { getStopByHeight, getStopIndex, useHyperspace } from '../../store/useHyperspace'
import { appendStops, mergeAll } from '../../lib/hyperspace/compactIndex'
import { landfallCoordApprox } from '../../lib/hyperspace/landfall'
import { EARTH_SCALE_EXP } from '../../lib/hyperspace/interest'
import { PLANET_CLEARANCE, easeOrbitTo, planetFrameDistance, planetHoldDistance, type Vec3 } from '../../lib/hyperspace/planetHold'
import { earthRadiusCells } from '../../lib/earthSurface'
import { markerCentre, type ViewAxes } from '../../lib/space'
import { selectStopInScene, stopPosition, viewEarth } from '../../hud/HyperspacePanel'
import { earthInRender } from '../Earth'
import { ORBIT_MAX_DISTANCE, ORBIT_MIN_DISTANCE } from '../camera'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const LAND = 720021
const ORBIT = 26

const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2])
const sub = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const along = (p: Vec3, d: Vec3, s: number): [number, number, number] => { const n = len(d); return [p[0] + d[0] / n * s, p[1] + d[1] / n * s, p[2] + d[2] / n * s] }

let loaded = false
beforeEach(() => {
  if (!loaded) {
    appendStops(getStopIndex(), [{ height: LAND, kind: 'landfall', merkleRoot: '0'.repeat(64), blockHash: 'cd'.repeat(32), coordExact: null, coordApprox: landfallCoordApprox('cd'.repeat(32)) }])
    mergeAll(getStopIndex())
    useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
    loaded = true
  }
  useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null })
  useCyberspace.getState().clearFocus()
})

describe('compass > EARTH > a block tapped', () => {
  it('the zoom stays 2^52; the orbit kept would back the camera off by the radius; the hold brings it in instead', () => {
    viewEarth()
    expect(useCyberspace.getState().scaleExp).toBe(EARTH_SCALE_EXP)
    // EARTH in its own frame: the camera 26 cells off its centre, on the side the landfall faces (the probe's case).
    const before = useCyberspace.getState()
    const earthBefore = earthInRender(before.anchor, EARTH_SCALE_EXP, 0, AXES)!
    const stop = getStopByHeight(LAND)!
    const blockBefore = markerCentre(stopPosition(stop), alignedOrigin(before.anchor, EARTH_SCALE_EXP), EARTH_SCALE_EXP, AXES)
    const facing = sub(blockBefore, earthBefore.centre)
    const camera = along(earthBefore.centre, facing, ORBIT)

    selectStopInScene(LAND)
    const after = useCyberspace.getState()
    expect(useHyperspace.getState().viewedStop).toBe(LAND)
    expect(after.scaleExp).toBe(EARTH_SCALE_EXP)

    // The same points in the new frame (anchored on the block): a frame change moves everything alike.
    const earth = earthInRender(after.anchor, EARTH_SCALE_EXP, 0, AXES)!
    const shift = sub(earth.centre, earthBefore.centre)
    const cam: Vec3 = [camera[0] + shift[0], camera[1] + shift[1], camera[2] + shift[2]]
    const target = markerCentre(stopPosition(stop), alignedOrigin(after.anchor, EARTH_SCALE_EXP), EARTH_SCALE_EXP, AXES)
    const radius = earthRadiusCells(EARTH_SCALE_EXP)
    expect(len(sub(target, earth.centre))).toBeCloseTo(radius, 0)

    // Before the fix: the camera moved with the pick, its offset kept, the planet's radius farther from its centre.
    const offset = sub(cam, earth.centre)
    const kept = along(target, offset, ORBIT)
    expect(len(sub(kept, earth.centre)) - ORBIT).toBeCloseTo(radius, 0)

    // The hold: the orbit comes in by the radius, the camera as far from the planet as it was.
    const d = planetHoldDistance(target, offset, earth.centre, len(sub(cam, earth.centre)), radius, ORBIT_MIN_DISTANCE, ORBIT_MAX_DISTANCE)!
    expect(d).toBeLessThan(ORBIT)
    expect(d).toBeCloseTo(ORBIT - radius, 1)
    expect(len(sub(along(target, offset, d), earth.centre))).toBeCloseTo(ORBIT, 6)
  })
})

describe('planetHoldDistance', () => {
  const R = earthRadiusCells(EARTH_SCALE_EXP)
  const C: Vec3 = [0, 0, 0]

  it('a block facing the camera: the orbit comes in by the radius', () => {
    expect(planetHoldDistance([0, 0, R], [0, 0, 1], C, ORBIT, R, ORBIT_MIN_DISTANCE, ORBIT_MAX_DISTANCE)).toBeCloseTo(ORBIT - R, 9)
  })

  it('a block on the limb: in a little, the camera as far from the planet as before', () => {
    const d = planetHoldDistance([R, 0, 0], [0, 0, 1], C, ORBIT, R, ORBIT_MIN_DISTANCE, ORBIT_MAX_DISTANCE)!
    expect(d).toBeCloseTo(Math.sqrt(ORBIT * ORBIT - R * R), 9)
    expect(d).toBeLessThan(ORBIT)
  })

  it('a block turned away: the camera stays as far from the centre, on its side, the orbit through the planet', () => {
    expect(planetHoldDistance([0, 0, -R], [0, 0, 1], C, ORBIT, R, ORBIT_MIN_DISTANCE, ORBIT_MAX_DISTANCE)).toBeCloseTo(ORBIT + R, 9)
  })

  it('after a pick held the orbit in (14 cells), a block turned away is still framed from outside the planet', () => {
    // The review's case: the orbit at 14, the camera 26 from the centre; the far-side block 38 back, not 14 (3 cells
    // from the centre, inside Earth).
    expect(planetHoldDistance([0, 0, -R], [0, 0, 1], C, ORBIT, R, ORBIT_MIN_DISTANCE, ORBIT_MAX_DISTANCE)).toBeGreaterThan(ORBIT)
  })

  it('at every angle and depth: the camera outside the planet, as far from it as it was, within the orbit\'s limits', () => {
    for (let a = 0; a < 360; a += 15) {
      for (const D of [R + 0.5, R + 3, 26, 60, 96]) {
        const t: Vec3 = [R * Math.cos((a * Math.PI) / 180), 0, R * Math.sin((a * Math.PI) / 180)]
        const dir: Vec3 = [0.3, 0.2, 1]
        const d = planetHoldDistance(t, dir, C, D, R, ORBIT_MIN_DISTANCE, ORBIT_MAX_DISTANCE)!
        expect(d).toBeLessThanOrEqual(ORBIT_MAX_DISTANCE)
        expect(d).toBeGreaterThanOrEqual(ORBIT_MIN_DISTANCE)
        const at = len(along(t, dir, d))
        expect(at).toBeGreaterThanOrEqual(R * PLANET_CLEARANCE - 1e-9)
        if (d > ORBIT_MIN_DISTANCE && d < ORBIT_MAX_DISTANCE) expect(at).toBeCloseTo(Math.max(D, R * PLANET_CLEARANCE), 6)
      }
    }
  })

  it('EARTH frames the globe at its standard 26, never inside it', () => {
    expect(planetFrameDistance(ORBIT, R, ORBIT_MIN_DISTANCE, ORBIT_MAX_DISTANCE)).toBe(ORBIT)
    expect(planetFrameDistance(ORBIT, 40, ORBIT_MIN_DISTANCE, ORBIT_MAX_DISTANCE)).toBeCloseTo(40 * PLANET_CLEARANCE, 9)
  })

  it('the ease goes in smoothly and never past its mark', () => {
    let cur = ORBIT
    const to = ORBIT - R
    const seen: number[] = []
    for (let i = 0; i < 120; i++) { cur = easeOrbitTo(cur, to, 1 / 60, 0.45); seen.push(cur) }
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeLessThanOrEqual(seen[i - 1])
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(to)
    expect(cur).toBeCloseTo(to, 0)
  })
})

