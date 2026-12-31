/**
 * trackCamFrame.test.ts - the chase camera's frame on the course (scene/trackRide.ts camFrame, FRAME_TAU; lib/track/follow.ts
 * camUp, camFwd) turns smoothly with the bike round the loop, the corkscrew, the wall ride, the half-pipe and the banked
 * turns, never flipping (owner, 2026-12-30: "the bike does a weird flip around the camera when going around the loop"),
 * and through a jump off the kicker keeps the up it took off with, so it stays above the bike (owner: "jumping in 3rd
 * person puts my camera under the track").
 */
import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { meridianCourse } from '../../lib/track/course'
import { freshRider, placeRider, stepRider, type RideInput } from '../../lib/track/follow'
import { CourseIndex } from '../../lib/track/surface'
import { camFrame, FRAME_TAU } from '../trackRide'

const course = meridianCourse()
const index = new CourseIndex(course.placed)
const full = (o: Partial<RideInput> = {}): RideInput => ({ target: 128, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: true, laneStrength: 1, jump: 0, ...o })

/** Ride from a piece's start at 128 for `seconds` at `fps`, the camera's frame eased as trackFrame eases it; the most its up turns in a frame, degrees, and what it saw. */
function ride(id: string, seconds: number, fps: number, input: Partial<RideInput> = {}) {
  const pl = course.placed.find((q) => q.def.id === id)!
  const r = freshRider()
  placeRider(course, r, pl.index, 0)
  r.v = 128
  const q = new Quaternion(), want = new Quaternion(), up = new Vector3(), was = new Vector3()
  camFrame(r.camFwd, r.camUp, q)
  was.set(0, 1, 0).applyQuaternion(q)
  const dt = 1 / fps, k = 1 - Math.exp(-dt / FRAME_TAU)
  let most = 0, anyMost = 0, topS = 1, air = 0, minAirUpDot = 1
  const pieces = new Set<string>()
  for (let t = 0; t < seconds; t += dt) {
    stepRider(course, index, r, dt, full(input), t)
    if (r.mode === 'road') pieces.add(course.placed[r.piece].def.id)
    else { air++; minAirUpDot = Math.min(minAirUpDot, r.camUp[1]) }
    if (camFrame(r.camFwd, r.camUp, want)) q.slerp(want, k)
    up.set(0, 1, 0).applyQuaternion(q)
    const turn = (Math.acos(Math.min(1, Math.max(-1, up.dot(was)))) * 180) / Math.PI
    // Half a second and more on the deck's top face: the loop, the wall, the pipe and the banks themselves. Over an edge
    // onto its underside and back (the track's own wrap, ridden straight off a bowl) the turn is the edge's, eased, and
    // only kept under `anyMost`.
    const top = r.mode === 'road' && r.face === 'top'
    topS = top ? topS + dt : 0
    if (topS > 0.5) most = Math.max(most, turn)
    anyMost = Math.max(anyMost, turn)
    was.copy(up)
  }
  return { most, anyMost, air, pieces, minAirUpDot }
}

describe('the chase camera on the course', () => {
  for (const id of ['LOOP-96', 'WALL', 'PIPE', 'BK-64-180', 'BK-128-90', 'BK-256-90', 'SB-96', 'TUN', 'RAMP-32']) {
    it(`${id} at 128 g/s: its up turns a few degrees a frame at most, never a flip`, () => {
      for (const fps of [60, 30]) {
        const r = ride(id, 4, fps)
        expect(r.pieces.has(id)).toBe(true)
        // At 128 g/s round a 48 radius loop the surface turns 2.7 degrees a frame at 60, 5.1 at 30: the camera never more.
        expect(r.most, `${id} at ${fps} fps`).toBeLessThan(fps === 60 ? 4 : 7)
        // Over an edge wrap too, eased: never a snap.
        expect(r.anyMost, `${id} at ${fps} fps, any frame`).toBeLessThan(fps === 60 ? 20 : 35)
      }
    })
  }
  it('off the kicker: in the air the camera keeps the up it took off with, never the flight\'s', () => {
    const r = ride('KICK-10', 3, 60)
    expect(r.air).toBeGreaterThan(10)
    // Took off from a deck facing up: its up stays up through the whole flight.
    expect(r.minAirUpDot).toBeGreaterThan(0.6)
  })
  it('a jump straight up with no speed across: the camera keeps its way and up', () => {
    const pl = course.placed.find((q) => q.def.id === 'ST-512')!
    const rr = freshRider()
    placeRider(course, rr, pl.index, 100)
    rr.v = 0
    stepRider(course, index, rr, 1 / 60, full({ target: 0, jump: 20 }), 0)
    for (let i = 0; i < 30; i++) stepRider(course, index, rr, 1 / 60, full({ target: 0 }), i / 60)
    expect(rr.mode).toBe('air')
    expect(rr.camUp[1]).toBeGreaterThan(0.99)
    expect(Number.isFinite(rr.up[0] + rr.up[1] + rr.up[2])).toBe(true)
  })
})
