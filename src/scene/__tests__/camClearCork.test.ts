/**
 * camClearCork.test.ts - the chase camera never sits in the course's geometry through a corkscrew (owner, 2027-01-01:
 * "the camera gets eaten by the corkscrew when driving the UNDERTOW"; lib/track/camClear.ts, scene/trackRide.ts
 * trackFrame). UNDERTOW through THE TIDEWAY's CORKSCREW 1024 at 256 and the Cyber Hornet through the Gauntlet's
 * CORKSCREW at 128, the camera's frame eased as trackFrame eases it, at several arms: the arm as asked is eaten
 * somewhere (so the case is met), the arm as cut never is, and a straight keeps the whole arm.
 */
import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { TIDEWAY } from '../../lib/track/hoverKit'
import { GAUNTLET, layCourse, type Course } from '../../lib/track/course'
import { freshRider, placeRider, stepRider, type RideInput } from '../../lib/track/follow'
import { CourseIndex } from '../../lib/track/surface'
import { camArmClear, camArmStep, camInside } from '../../lib/track/camClear'
import { camFrame, FRAME_TAU } from '../trackRide'

const hover = { wallGravity: 0, lipBand: 0, lipCost: 0.9 }

function pass(c: Course, id: string, v: number, seconds: number, eyeG: number, behind: number, rise: number, input: Partial<RideInput>, w0 = 0) {
  const index = new CourseIndex(c.placed)
  const pl = c.placed.find((q) => q.def.id === id)!
  const r = freshRider()
  placeRider(c, r, pl.index, 0)
  r.v = v
  r.w = w0
  const q = new Quaternion(), want = new Quaternion(), fwd = new Vector3(), up = new Vector3(), right = new Vector3(), upSq = new Vector3()
  camFrame(r.camFwd, r.camUp, q)
  const dt = 1 / 60, k = 1 - Math.exp(-dt / FRAME_TAU)
  let arm = 1, rawIn = 0, cutIn = 0, frames = 0, leastArm = 1
  const pieces = new Set<string>()
  for (let t = 0; t < seconds; t += dt) {
    const ev = stepRider(c, index, r, dt, { target: v, accel: 40, decel: 22, yawRate: 0, push: 0, laneOn: w0 === 0, laneStrength: 1, jump: 0, top: v, ...input }, t)
    if (ev.some((e) => e.kind === 'lost')) break
    // On the road and in the air off it alike (a wall ridden over its top in the twist flies off through the channel).
    if (r.mode === 'road') pieces.add(c.placed[r.piece].def.id)
    if (camFrame(r.camFwd, r.camUp, want)) q.slerp(want, k)
    fwd.set(0, 0, -1).applyQuaternion(q)
    up.set(0, 1, 0).applyQuaternion(q)
    right.crossVectors(fwd, up).normalize()
    upSq.crossVectors(right, fwd).normalize()
    const eye = [r.at[0] + r.camUp[0] * eyeG, r.at[1] + r.camUp[1] * eyeG, r.at[2] + r.camUp[2] * eyeG]
    const cam = [0, 1, 2].map((i) => eye[i] - fwd.getComponent(i) * behind + upSq.getComponent(i) * rise)
    const clear = camArmClear(index, eye, cam)
    arm = camArmStep(arm, clear, dt, frames === 0)
    const at = [0, 1, 2].map((i) => eye[i] + (cam[i] - eye[i]) * arm)
    frames++
    if (clear < 1) rawIn++
    if (camInside(index, at) || camArmClear(index, eye, at) < 0.98) cutIn++
    leastArm = Math.min(leastArm, arm)
  }
  return { rawIn, cutIn, frames, leastArm, pieces }
}

describe('the chase camera through a corkscrew', () => {
  const tide = layCourse(TIDEWAY)
  const gauntlet = layCourse(GAUNTLET)
  const arms: ReadonlyArray<readonly [number, number]> = [[10, 2], [20, 4], [32, 6], [48, 10]]

  it('UNDERTOW through CORKSCREW 1024 at 256, down its middle and up either wall: eaten as asked somewhere, never as cut', () => {
    let eaten = 0
    for (const w0 of [0, 20, -30]) for (const [behind, rise] of arms) {
      const got = pass(tide, 'HV-CORK-1024', 256, 4.6, 1.2, behind, rise, { hover }, w0)
      expect(got.pieces.has('HV-CORK-1024')).toBe(true)
      expect(got.frames).toBeGreaterThan(60)
      expect(got.cutIn).toBe(0)
      eaten += got.rawIn
    }
    expect(eaten).toBeGreaterThan(0)
  })

  it('the Cyber Hornet through the Gauntlet\'s CORKSCREW at 128: never in it as cut', () => {
    for (const [behind, rise] of arms) {
      const got = pass(gauntlet, 'CORK', 128, 3.5, 1, behind, rise, {})
      expect(got.pieces.has('CORK')).toBe(true)
      expect(got.cutIn).toBe(0)
    }
  })

  it('a straight keeps the whole arm', () => {
    const got = pass(tide, 'HV-ST-1024', 128, 2, 1.2, 20, 4, { hover })
    expect(got.leastArm).toBe(1)
  })
})

describe('the chase camera with the bike wrapped under a deck', () => {
  // Owner, 2027-01-02: "When I go over the edge in a Hornet, the camera goes WAY WAY close to the back end of the Hornet
  // and I can barely see. Fixes when I come over the edge to the right side again."
  const gauntlet = layCourse(GAUNTLET)
  const index = new CourseIndex(gauntlet.placed)

  it('the Cyber Hornet riding a straight\'s underside at speed keeps its whole chase arm, at every arm', () => {
    const pl = gauntlet.placed.find((q) => q.def.id === 'ST-64') ?? gauntlet.placed.find((q) => /^ST/.test(q.def.id))!
    for (const [behind, rise] of [[10, 2], [20, 4], [32, 6]] as const) {
      const r = freshRider()
      placeRider(gauntlet, r, pl.index, 4)
      r.face = 'under'
      r.v = 128
      const q = new Quaternion(), fwd = new Vector3(), up = new Vector3(), right = new Vector3(), upSq = new Vector3()
      let least = 1, frames = 0
      for (let t = 0; t < 0.4; t += 1 / 60) {
        stepRider(gauntlet, index, r, 1 / 60, { target: 128, accel: 40, decel: 22, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0, top: 128 }, t)
        if (r.mode !== 'road' || r.face !== 'under' || r.piece !== pl.index) break
        camFrame(r.camFwd, r.camUp, q)
        fwd.set(0, 0, -1).applyQuaternion(q)
        up.set(0, 1, 0).applyQuaternion(q)
        right.crossVectors(fwd, up).normalize()
        upSq.crossVectors(right, fwd).normalize()
        const eye = [r.at[0] + r.camUp[0], r.at[1] + r.camUp[1], r.at[2] + r.camUp[2]]
        const cam = [0, 1, 2].map((i) => eye[i] - fwd.getComponent(i) * behind + upSq.getComponent(i) * rise)
        least = Math.min(least, camArmClear(index, eye, cam))
        frames++
      }
      expect(frames, 'frames riding the underside').toBeGreaterThan(10)
      // Upside down: its up is the world's down.
      expect(r.camUp[1]).toBeLessThan(-0.9)
      expect(least, `the arm kept at ${behind} behind`).toBe(1)
    }
  })

  it('a camera put through the deck from the underside is still cut', () => {
    const pl = gauntlet.placed.find((q) => /^ST/.test(q.def.id))!
    const r = freshRider()
    placeRider(gauntlet, r, pl.index, 4)
    r.face = 'under'
    stepRider(gauntlet, index, r, 1 / 60, { target: 0, accel: 40, decel: 22, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0, top: 128 }, 0)
    const eye = [r.at[0] + r.camUp[0], r.at[1] + r.camUp[1], r.at[2] + r.camUp[2]]
    // Straight up through the deck to the open air over its top.
    const cam = [eye[0] - r.camUp[0] * 6, eye[1] - r.camUp[1] * 6, eye[2] - r.camUp[2] * 6]
    expect(camArmClear(index, eye, cam)).toBeLessThan(0.5)
  })
})
