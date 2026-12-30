/**
 * hornetChase.test.ts - the Cyber Hornet's chase camera (VIEW behind the rider, scene/followCam.ts, with the bike's own
 * `ground.chase` rise) shows the road ahead over the bike (the coordinator, 2026-12-30: "the chase view still hides the
 * road ... put the horizon above the bike's top, with the road ahead visible over the bike, at rest, at 128 and leaned,
 * at both sizes"). The look is tipped as the seat tips it (lib/ships/ground/ride.ts ridePitch), the camera stands where
 * Scene.tsx puts it (shipViewShare, the afterburner's ease back), and the bike's highest point, its fans' tips open, is
 * projected with the horizon.
 */
import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { FollowCam, type FollowFrame } from '../followCam'
import { CAMERA_NEAR, FOV } from '../camera'
import { HORNET } from '../../lib/ships/shipDef'
import { ridePitch, tanHalfFor } from '../../lib/ships/ground/ride'
import { shipReach, shipViewShare } from '../../lib/ships/outside'
import { HORNET_EYE, HORNET_SCALE } from '../../lib/ships/hornet/look'

const UP = new Vector3(0, 1, 0)
const open = (_f: Vector3, _d: Vector3, length: number): number => length
/** The fans' tips, open: the bike's highest point, 1.0 over the eye and 1 to 3 behind it at scale 1 (model.ts fanPair, measured). */
const FAN_TOPS = [1.0, 2.0, 3.0].map((back) => new Vector3(0, 1.0 * HORNET_SCALE, back * HORNET_SCALE))
const HOOPS = new Vector3(0, -HORNET_EYE[1] * HORNET_SCALE, 0)

/** Where a point lands on the screen, as a share of its height from the top. */
const down = (p: Vector3, cam: PerspectiveCamera): number => 0.5 - p.clone().project(cam).y / 2

function chase(width: number, height: number, burn: number, roll = 0): { horizon: number; top: number; hoops: number } {
  const aspect = width / height
  const cam = new PerspectiveCamera(FOV, aspect, CAMERA_NEAR, 6000)
  // A tall screen widens the camera as the rig does (tanHalfFor).
  cam.fov = (2 * Math.atan(tanHalfFor(FOV, aspect)) * 180) / Math.PI
  cam.updateProjectionMatrix()
  const pitch = ridePitch(tanHalfFor(FOV, aspect), HORNET.ground!.view!.horizon)
  const look = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -pitch)
  const eye = new Vector3(0, 0, 0)
  const f = new FollowCam()
  const zoom = shipViewShare(HORNET.id, aspect, tanHalfFor(FOV, aspect), burn)
  const frame: FollowFrame = { on: true, dt: 1 / 30, shift: [0, 0, 0], up: UP, body: shipReach(HORNET.id), zoom, slidesIn: true, free: open, roll, rise: HORNET.ground!.chase?.rise }
  for (let i = 0; i < 60; i++) { f.restore(cam); cam.position.copy(eye); cam.quaternion.copy(look); f.apply(cam, frame) }
  cam.updateMatrixWorld()
  const horizon = down(new Vector3(0, cam.position.y, -1e5), cam)
  return { horizon, top: Math.min(...FAN_TOPS.map((p) => down(p, cam))), hoops: down(HOOPS, cam) }
}

describe("the Cyber Hornet's chase camera", () => {
  for (const [w, h] of [[390, 844], [1440, 900], [1280, 800]]) {
    for (const [what, burn, roll] of [['at rest', 0, 0], ['at 128', 1, 0], ['leaned', 1, 0.3]] as const) {
      it(`${w}x${h}, ${what}: the horizon well above the bike's top, the road open over it, the bike whole on the screen`, () => {
        const c = chase(w, h, burn, roll)
        // The road ahead shows over the bike: a fifth of the screen at least between the horizon and the fan tips.
        expect(c.top - c.horizon, JSON.stringify(c)).toBeGreaterThan(0.2)
        // The horizon in the upper third, and the bike's hoops on the screen.
        expect(c.horizon).toBeLessThan(1 / 3)
        expect(c.hoops).toBeLessThan(0.85)
      })
    }
  }
})
