/**
 * surveyCam.test.ts - the Region Marker's size survey camera (scene/surveyCam.ts), driven frame by frame as the rig
 * drives it (given back first, taken last, the scene committing each scale a frame after it is asked): out to a tier
 * with every 2^x step seamless on screen, turned round mid-move, and home again to exactly the rig's own pose at the
 * scale it began at.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { useCyberspace } from '../../store/useCyberspace'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { setMarkerOnForTest } from '../../lib/marker/markerFlag'
import { beginSurvey, endSurvey, finishSurvey, useMarkerSurvey } from '../../store/markerSurvey'
import { resetSurveyCamForTest, surveyCam, surveyCamApply, surveyCamRestore } from '../surveyCam'

const SIZE = { width: 1440, height: 900, left: 0, top: 0 }
const at = { x: (1n << 80n) + 123_456_789n, y: (1n << 70n) + 98_765n, z: (1n << 75n) + 4_242_424n }
let now = 0
let camera: PerspectiveCamera
/** The rig's own pose: first person, at your eye, looking a little down and to one side. */
const rigPos = new Vector3(0.1, 0.6, 0.05)
const rigQuat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.25))
const eye = new Vector3()

interface Seen { t: number; scale: number; pos: Vector3; applied: boolean }

/** One frame as the rig runs it: the survey's picture given back, the rig's pose, the scene's commit, the picture taken. */
function frame(): Seen {
  surveyCamRestore(camera)
  // The rig goes on from where it left off: nothing moves you under the card.
  expect(camera.position.distanceTo(rigPos)).toBeLessThan(1e-9)
  camera.position.copy(rigPos)
  camera.quaternion.copy(rigQuat)
  camera.updateMatrixWorld()
  // React committed last frame's scale by now (lib/renderFrame.ts).
  commitScale(useCyberspace.getState().scaleExp)
  eye.copy(rigPos)
  surveyCamApply(camera, SIZE, eye)
  const seen = { t: now, scale: useCyberspace.getState().scaleExp, pos: camera.position.clone(), applied: surveyCam.applied }
  now += 1000 / 60
  return seen
}

/** Frames until `done`, at most `max`. */
function run(done: () => boolean, max = 1200): Seen[] {
  const out: Seen[] = []
  for (let i = 0; i < max && !done(); i++) out.push(frame())
  return out
}

/** Each 2^x step in the trace: how far your gibson moved on screen over it, and the most it moved over the frames beside it. */
function steps(trace: Array<[number, number, number, number]>): Array<{ px: number; around: number }> {
  const move = (i: number): number => (i > 0 && i < trace.length ? Math.hypot(trace[i][2] - trace[i - 1][2], trace[i][3] - trace[i - 1][3]) : 0)
  const out: Array<{ px: number; around: number }> = []
  for (let i = 1; i < trace.length; i++) {
    if (trace[i][1] === trace[i - 1][1]) continue
    out.push({ px: move(i), around: Math.max(move(i - 2), move(i - 1), move(i + 1), move(i + 2)) })
  }
  return out
}

beforeEach(() => {
  now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  setMarkerOnForTest(true)
  resetSurveyCamForTest()
  useCyberspace.setState({ walking: true, scaleExp: 0, anchor: { ...at }, cursor: { ...at }, position: { ...at } })
  commitAnchor(useCyberspace.getState().anchor)
  commitScale(0)
  camera = new PerspectiveCamera(50, SIZE.width / SIZE.height, 0.05, 6000)
  camera.position.copy(rigPos)
  camera.quaternion.copy(rigQuat)
  surveyCam.trace = []
})

afterEach(() => {
  vi.restoreAllMocks()
  surveyCam.trace = null
  finishSurvey()
  resetSurveyCamForTest()
  setMarkerOnForTest(null)
  useCyberspace.setState({ walking: false, scaleExp: 0 })
})

describe('the size survey camera', () => {
  it('goes out to the Grid through seamless 2^x steps, and settles', () => {
    beginSurvey(12, at, 0)
    const seen = run(() => useMarkerSurvey.getState().settled)
    expect(useMarkerSurvey.getState().settled).toBe(true)
    const scale = useCyberspace.getState().scaleExp
    expect(scale).toBeGreaterThanOrEqual(7)
    expect(scale).toBeLessThanOrEqual(10)
    expect(seen.length).toBeGreaterThan(40)
    const s = steps(surveyCam.trace!)
    expect(s.length).toBe(scale)
    for (const j of s) expect(j.px).toBeLessThanOrEqual(Math.max(3, j.around * 2.5))
    // Out of you, with the tools resting and the walk held.
    expect(surveyCam.engaged).toBe(true)
    expect(surveyCam.gibsons).toBeGreaterThan(4096)
  })

  it('turns round mid-move without a jump and settles on the new tier', () => {
    beginSurvey(30, at, 0)
    run(() => false, 50)
    const before = surveyCam.gibsons
    beginSurvey(5, at, 0)
    const after = run(() => useMarkerSurvey.getState().settled)
    expect(useMarkerSurvey.getState()).toMatchObject({ settled: true, tier: 5 })
    // The first frame after the turn is where the last one was heading, not somewhere new.
    const g = after.length ? surveyCam.gibsons : before
    expect(g).toBeGreaterThan(32)
    expect(g).toBeLessThan(2000)
    for (const j of steps(surveyCam.trace!)) expect(j.px).toBeLessThanOrEqual(Math.max(3, j.around * 2.5))
  })

  it('comes home to exactly the rig pose and scale, smoothly, and clears', () => {
    beginSurvey(16, at, 0)
    run(() => useMarkerSurvey.getState().settled)
    expect(useCyberspace.getState().scaleExp).toBeGreaterThan(8)
    endSurvey()
    expect(useMarkerSurvey.getState().leaving).toBe(true)
    const home = run(() => !useMarkerSurvey.getState().active)
    expect(useMarkerSurvey.getState().active).toBe(false)
    expect(useCyberspace.getState().scaleExp).toBe(0)
    expect(surveyCam.engaged).toBe(false)
    // The last frames at 2^0 glide onto the rig's pose: no step bigger than a small glide.
    const last = home.filter((f) => f.scale === 0 && f.applied).slice(-12)
    expect(last.length).toBeGreaterThan(5)
    for (let i = 1; i < last.length; i++) expect(last[i].pos.distanceTo(last[i - 1].pos)).toBeLessThan(0.5)
    expect(last[last.length - 1].pos.distanceTo(rigPos)).toBeLessThan(0.05)
    // And the next frame is the rig's own, untouched.
    const after = frame()
    expect(after.applied).toBe(false)
    expect(camera.position.distanceTo(rigPos)).toBeLessThan(1e-9)
    expect(camera.quaternion.angleTo(rigQuat)).toBeLessThan(1e-9)
  })

  it('puts the scale back at once if WALK ends under it', () => {
    beginSurvey(20, at, 0)
    run(() => useCyberspace.getState().scaleExp > 5)
    useCyberspace.setState({ walking: false })
    frame()
    expect(useCyberspace.getState().scaleExp).toBe(0)
    expect(useMarkerSurvey.getState().active).toBe(false)
  })
})
