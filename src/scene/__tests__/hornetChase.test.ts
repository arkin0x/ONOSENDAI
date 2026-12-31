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
import { chaseRise, chaseStep, freshChase, ridePitch, tanHalfFor } from '../../lib/ships/ground/ride'
import { shipReach, shipViewShare } from '../../lib/ships/outside'
import { HORNET_EYE, HORNET_SCALE } from '../../lib/ships/hornet/look'

const UP = new Vector3(0, 1, 0)
const open = (_f: Vector3, _d: Vector3, length: number): number => length
/** The fans' tips, open: the bike's highest point, 1.0 over the eye and 1 to 3 behind it at scale 1 (model.ts fanPair, measured). */
const FAN_TOPS = [1.0, 2.0, 3.0].map((back) => new Vector3(0, 1.0 * HORNET_SCALE, back * HORNET_SCALE))
const HOOPS = new Vector3(0, -HORNET_EYE[1] * HORNET_SCALE, 0)

/** Where a point lands on the screen, as a share of its height from the top. */
const down = (p: Vector3, cam: PerspectiveCamera): number => 0.5 - p.clone().project(cam).y / 2

function chase(width: number, height: number, burn: number, roll = 0): { horizon: number; top: number; hoops: number; tall: number; wide: number; low: number; arm: number; restLow: number; restTop: number; finW: number } {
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
  const frame: FollowFrame = { on: true, dt: 1 / 30, shift: [0, 0, 0], up: UP, body: shipReach(HORNET.id), zoom, slidesIn: true, free: open, roll, rise: chaseRise(g, burn > 0 ? 1 : 0), nearest: HORNET.ground!.chase?.nearest, level: HORNET.ground!.chase?.level }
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
  // At rest, as the owner's picture shows it (owner-2026-12-30-chase-target.webp): the rear tyre's foot, the tail's top
  // (the seat hump, the bike's top with the fans folded), the folded fans' tips either side.
  const at = (x: number, y: number, z: number): Vector3 => new Vector3(x - HORNET_EYE[0], y - HORNET_EYE[1], z - HORNET_EYE[2]).multiplyScalar(HORNET_SCALE)
  const restLow = down(at(0, -0.27, 2.2), cam), restTop = down(at(0, 2.0, 2.0), cam)
  const finW = (at(1.0, 1.2, 1.6).project(cam).x - at(-1.0, 1.2, 1.6).project(cam).x) / 2
  return { horizon, top, hoops, tall: Math.max(...ys) - Math.min(...ys), wide: Math.max(...xs) - Math.min(...xs), low: Math.max(...ys), arm: cam.position.length(), restLow, restTop, finW }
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
      it(`${w}x${h}, ${what}: the horizon at the middle, the bike wholly under it with a gap, as large as that allows`, () => {
        const c = chase(w, h, burn, roll)
        if (process.env.CHASE_DBG) appendFileSync(process.env.CHASE_DBG, `${w}x${h} ${what} ${JSON.stringify(c)}\n`)
        // The horizon and the road's vanishing point at the middle of the screen, the bike wholly under it with a gap
        // of at least 5% of the screen between its top and the horizon (owner, 2026-12-30: "the horizon and oncoming track
        // are dead center and have clearance above the bike"): at rest its top is the seat hump (the fans folded), at
        // speed the fans' tips, open.
        expect(Math.abs(c.horizon - 0.5), JSON.stringify(c)).toBeLessThan(0.02)
        const gap = (burn > 0 ? c.top : c.restTop) - c.horizon
        expect(gap, JSON.stringify(c)).toBeGreaterThan(0.05)
        // As large as that allows: the rear tyre's foot near the bottom of the screen and on it, the bike a good size.
        expect(c.restLow, JSON.stringify(c)).toBeLessThan(0.99)
        if (burn === 0) expect(c.restLow - c.restTop, JSON.stringify(c)).toBeGreaterThan(0.25)
        // About a third of the screen wide or more with its fins (the owner's picture: four tenths).
        if (burn === 0) expect(c.finW, JSON.stringify(c)).toBeGreaterThan(w < h ? 0.3 : 0.15)
      })
    }
  }
})
