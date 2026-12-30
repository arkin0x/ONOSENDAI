/**
 * hornetChase.test.ts - the Cyber Hornet's chase camera (VIEW behind the rider, scene/followCam.ts, with the bike's own
 * `ground.chase` rise) shows the road ahead over the bike (the coordinator, 2026-12-30: "the chase view still hides the
 * road ... put the horizon above the bike's top, with the road ahead visible over the bike, at rest, at 128 and leaned,
 * at both sizes"). The look is tipped as the seat tips it (lib/ships/ground/ride.ts ridePitch), the camera stands where
 * Scene.tsx puts it (shipViewShare, the afterburner's ease back), and the bike's highest point, its fans' tips open, is
 * projected with the horizon.
 */
import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { FollowCam, type FollowFrame } from '../followCam'
import { CAMERA_NEAR, FOV } from '../camera'
import { HORNET } from '../../lib/ships/shipDef'
import { chaseStep, freshChase, ridePitch, tanHalfFor } from '../../lib/ships/ground/ride'
import { shipReach, shipViewShare } from '../../lib/ships/outside'
import { HORNET_EYE, HORNET_SCALE } from '../../lib/ships/hornet/look'

const UP = new Vector3(0, 1, 0)
const open = (_f: Vector3, _d: Vector3, length: number): number => length
/** The fans' tips, open: the bike's highest point, 1.0 over the eye and 1 to 3 behind it at scale 1 (model.ts fanPair, measured). */
const FAN_TOPS = [1.0, 2.0, 3.0].map((back) => new Vector3(0, 1.0 * HORNET_SCALE, back * HORNET_SCALE))
const HOOPS = new Vector3(0, -HORNET_EYE[1] * HORNET_SCALE, 0)

/** Where a point lands on the screen, as a share of its height from the top. */
const down = (p: Vector3, cam: PerspectiveCamera): number => 0.5 - p.clone().project(cam).y / 2

function chase(width: number, height: number, burn: number, roll = 0): { horizon: number; top: number; hoops: number; tall: number; wide: number; low: number; arm: number } {
  const aspect = width / height
  const cam = new PerspectiveCamera(FOV, aspect, CAMERA_NEAR, 6000)
  // A tall screen widens the camera as the rig does (tanHalfFor); the chase widens it more with speed (chaseStep).
  const g = HORNET.ground!
  let c = freshChase()
  for (let i = 0; i < 120; i++) c = chaseStep(c, 128 * burn, 128, 1 / 30, g)
  const lens = (2 * Math.atan(tanHalfFor(FOV, aspect)) * 180) / Math.PI
  cam.fov = lens + c.fov
  cam.updateProjectionMatrix()
  const pitch = ridePitch(tanHalfFor(FOV, aspect), HORNET.ground!.view!.horizon)
  const look = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -pitch)
  const eye = new Vector3(0, 0, 0)
  const f = new FollowCam()
  const zoom = shipViewShare(HORNET.id, aspect, tanHalfFor(FOV, aspect), 0) * c.share
  const frame: FollowFrame = { on: true, dt: 1 / 30, shift: [0, 0, 0], up: UP, body: shipReach(HORNET.id), zoom, slidesIn: true, free: open, roll, rise: HORNET.ground!.chase?.rise }
  for (let i = 0; i < 60; i++) { f.restore(cam); cam.position.copy(eye); cam.quaternion.copy(look); f.apply(cam, frame) }
  cam.updateMatrixWorld()
  const horizon = down(new Vector3(0, cam.position.y, -1e5), cam)
  const top = Math.min(...FAN_TOPS.map((p) => down(p, cam))), hoops = down(HOOPS, cam)
  // How big the bike is on the screen, as shares of the screen's height and width, and how low its lowest point is.
  const ys: number[] = [], xs: number[] = []
  // The hoops' feet, the front hoop's nose and the rear's tail, both hoops' sides, the fans' tips open (model.ts).
  const PARTS = [[0, -0.27, -2.3], [0, -0.27, 2.2], [0, 0.63, -3.2], [0, 0.63, 3.1], [-0.3, -0.2, 2.2], [0.3, -0.2, 2.2], [-0.75, 3.05, 3], [0.75, 3.05, 3], [-0.75, 3.05, 1], [0.75, 3.05, 1]]
  for (const [x, y, z] of PARTS) {
    const p = new Vector3(x - HORNET_EYE[0], y - HORNET_EYE[1], z - HORNET_EYE[2]).multiplyScalar(HORNET_SCALE)
    ys.push(down(p, cam)); xs.push(p.project(cam).x / 2)
  }
  return { horizon, top, hoops, tall: Math.max(...ys) - Math.min(...ys), wide: Math.max(...xs) - Math.min(...xs), low: Math.max(...ys), arm: cam.position.length() }
}

describe("the Cyber Hornet's chase camera", () => {
  it('eases back with speed, about a fifth farther at 128, and the view widens; gaining speed puts it farther still, braking nearer', () => {
    const g = HORNET.ground!
    let c = freshChase()
    c = chaseStep(c, 0, 128, 1 / 30, g)
    const rest = c.share
    let most = 0, steps = 0
    for (let v = 0; v <= 128; v += 64 / 30) { const was = c.share; c = chaseStep(c, v, 128, 1 / 30, g); most = Math.max(most, Math.abs(c.share - was)); steps++ }
    const gaining = c.share
    for (let i = 0; i < 90; i++) c = chaseStep(c, 128, 128, 1 / 30, g)
    expect(c.share / rest).toBeGreaterThan(1.18)
    expect(c.share / rest).toBeLessThan(1.3)
    expect(c.fov).toBeGreaterThan(12)
    expect(c.fov).toBeLessThan(18)
    // While gaining it stood farther than where 128 settles it, relative to the speed it had: the bike pulled ahead.
    expect(gaining).toBeGreaterThan(rest * (1 + g.chase!.far! * 0.8))
    // Never a snap: no frame moves it more than a percent or two.
    expect(most).toBeLessThan(0.02 * rest)
    const settled = c.share
    for (let v = 128; v >= 0; v -= 64 / 30) c = chaseStep(c, v, 128, 1 / 30, g)
    expect(c.share).toBeLessThan(settled)
    expect(steps).toBeGreaterThan(10)
  })
  for (const [w, h] of [[390, 844], [1440, 900], [1280, 800]]) {
    for (const [what, burn, roll] of [['at rest', 0, 0], ['at 128', 1, 0], ['leaned', 1, 0.3]] as const) {
      it(`${w}x${h}, ${what}: the horizon well above the bike's top, the road open over it, the bike whole on the screen`, () => {
        const c = chase(w, h, burn, roll)
        if (process.env.CHASE_DBG) appendFileSync(process.env.CHASE_DBG, `${w}x${h} ${what} ${JSON.stringify(c)}\n`)
        // The road ahead shows over the bike: a fifth of the screen at least between the horizon and the fan tips.
        expect(c.top - c.horizon, JSON.stringify(c)).toBeGreaterThan(0.2)
        // The horizon in the upper third, and the bike's hoops on the screen.
        expect(c.horizon).toBeLessThan(1 / 3)
        expect(c.hoops).toBeLessThan(0.85)
        // Close enough to see the bike (owner, 2026-12-30: "seems really far away"): over a quarter of the screen tall at
        // rest, a fifth at 128 with the view widened, and whole on it.
        expect(c.tall, JSON.stringify(c)).toBeGreaterThan(burn > 0 ? 0.18 : 0.26)
        expect(c.wide).toBeLessThan(0.9)
        expect(c.low).toBeLessThan(0.97)
      })
    }
  }
})
