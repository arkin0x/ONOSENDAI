/**
 * brawlerRound9.test.ts - the owner's round 9 (2026-12-29):
 * - every missile starts in a tube ("please don't fail to rectify this again, this is the third time"): over three
 *   SCATTER salvos and rapid holds past the tubes' count, from the seat and from behind, each launch's nose is at the
 *   mouth of a tube as it is drawn that moment (launch.ts drawnMouth: the very matrices it is drawn with);
 * - LAUNCH flips the launchers up, back and out, and a missile flies the swarm pod's peel-back sweep out of its tube;
 * - the volley spreads wider; the gatling hits harder, flies four times faster and spreads half a gibson;
 * - the throttle never stays stuck after W and Shift, in whatever order they come up, or when the keys go unheard;
 * - the launch sounds pan to the screen's side; the bars to the pods are gone; one landing mark a missile, half strength.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Matrix4, Object3D, PerspectiveCamera, Vector3 } from 'three'
import * as packed from '../brawlerData'
import { POD_BAR, brawlerPart, setBrawlerDataForTest } from '../data'
import { TUBES_LOCAL, brawlerDrawn, brawlerLaunch, brawlerSeat, lastLaunchFrom } from '../launch'
import { BRAWLER_EYE, BRAWLER_SCALE, SEAT_UPRIGHT, SEAT_WIDE, launcherMatrix, seatTrue } from '../model'
import { fillRack, lastTube } from '../tubeRack'
import { SPLAY_MS, holdSplay, resetSplay, splayAt } from '../splay'
import { MARK_INK } from '../targetMarks'
import * as marks from '../targetMarks'
import { swarmDrawn, swarmFrame, swarmGone } from '../../../swarm/swarmDrawn'
import { DART_NOSE } from '../../../swarm/dartShape'
import { DEFAULT_TUNING, PATH_FLOATS, SWEEP_MAX, SWEEP_MIN, frameOf, launcherAt, planFlight } from '../../../swarm/swarmFlight'
import { shipDrive } from '../../drive'
import { GATLING_COIL, GATLING_TRACER_S, ROUNDS_SHARE, roundsFor } from '../../gatling'
import { BRAWLER } from '../../shipDef'
import { shipLook } from '../../flight'
import '../../looks'
import { panOf } from '../../../../store/useSwarm'
import { bandFrame, holdBurn, holdReverse, shipKeysReleased, throttleUp, throttleUpLet, useShip } from '../../../../store/useShip'

beforeAll(() => setBrawlerDataForTest(packed as never))
afterAll(() => setBrawlerDataForTest(null))

describe('every missile starts in a tube', () => {
  // The field as the game draws it: half a scene unit a cell, mirrored (cell Z outward), somewhere in the scene.
  const field = new Matrix4().makeTranslation(-40, 12, 7).multiply(new Matrix4().makeScale(0.5, 0.5, -0.5))
  // The camera: turned and somewhere; the cockpit's matrix: the dip, a little sway, the eye.
  const eye = new Matrix4().makeRotationY(0.7).multiply(new Matrix4().makeRotationX(-0.2)).setPosition(3, 9, -4)
  const rig = new Matrix4().makeRotationZ(0.03).multiply(new Matrix4().makeRotationX(SEAT_UPRIGHT.dip!)).multiply(new Matrix4().makeTranslation(-BRAWLER_EYE[0], -BRAWLER_EYE[1], -BRAWLER_EYE[2]))
  const camera = new PerspectiveCamera(102, 1500 / 1560, 0.01, 1000)
  camera.matrixWorld.copy(eye); camera.matrixWorldInverse.copy(eye).invert()
  /** A point of the eye's space, in ship units (the cockpit's), on a 1500 x 1560 screen, px. */
  const px = (v: Vector3): [number, number] => { const p = v.clone().applyMatrix4(camera.projectionMatrix); return [(p.x + 1) * 750, (1 - p.y) * 780] }
  let now = 0
  beforeEach(() => {
    resetSplay(); fillRack(); now = 10_000
    swarmDrawn.field.copy(field); swarmDrawn.hand = -1
    brawlerDrawn.eye.copy(eye)
    brawlerSeat.rig = rig; brawlerSeat.place = SEAT_UPRIGHT; brawlerSeat.dip = SEAT_UPRIGHT.dip!; brawlerSeat.hand = -1
    shipDrive.outsideAim = false
  })
  afterEach(() => { brawlerSeat.rig = null; brawlerSeat.place = null; brawlerDrawn.ship = null; swarmDrawn.at = -Infinity; swarmDrawn.prevAt = -Infinity; swarmDrawn.live = false; brawlerDrawn.eyeAt = -Infinity; shipDrive.outsideAim = false })

  /** A launch at `t` from `side`: its nose in the eye's space (ship units), the drawn mouth of the tube it took, and the gap, px. */
  const launchAt = (t: number, side: 1 | -1, outside: Object3D | null = null) => {
    swarmFrame(t); brawlerDrawn.eyeAt = t
    const p0 = [0, 0, 0], dir = [0, 0, 0]
    brawlerLaunch([0, 0, 0], frameOf([0, 0, 1]), side, t, p0, dir)
    const nose = new Vector3(p0[0] + DART_NOSE * dir[0], p0[1] + DART_NOSE * dir[1], p0[2] + DART_NOSE * dir[2])
    const k = BRAWLER_SCALE * field.getMaxScaleOnAxis()
    // Into the eye's space, in the cockpit's units: the field, the camera's inverse, the cockpit's size.
    const e = nose.clone().applyMatrix4(field).applyMatrix4(camera.matrixWorldInverse).multiplyScalar(1 / k)
    const tube = TUBES_LOCAL[lastTube(side)]
    const ship = outside ? new Matrix4().copy(field).invert().multiply(outside.matrixWorld) : null
    const mouth = ship
      ? new Vector3(...tube).applyMatrix4(launcherMatrix(null, side, new Matrix4(), splayAt(t))).applyMatrix4(ship).applyMatrix4(field).applyMatrix4(camera.matrixWorldInverse).multiplyScalar(1 / k)
      : new Vector3(...tube).applyMatrix4(launcherMatrix(SEAT_UPRIGHT, side, new Matrix4(), splayAt(t))).applyMatrix4(rig)
    const a = px(e), b = px(mouth)
    return { from: lastLaunchFrom, gap: Math.hypot(a[0] - b[0], a[1] - b[1]), depth: e.distanceTo(mouth) }
  }

  it('from the seat: three SCATTER salvos, a hold let go mid flip and held again, every launch at a tube mouth as drawn', () => {
    let worst = 0, n = 0
    for (let salvo = 0; salvo < 3; salvo++) {
      holdSplay(true, now)
      // Launches from the first moment (the flip still coming in) every 25 ms, the sides in turn, far past 7 tubes a side.
      for (let i = 0; i < 40; i++) {
        const r = launchAt(now + i * 25, i % 2 ? -1 : 1)
        expect(r.from).toBe('drawn')
        worst = Math.max(worst, r.gap, r.depth * 100); n++
      }
      // A rapid hold: let go half way back, held again.
      holdSplay(false, now + 1000)
      holdSplay(true, now + 1000 + SPLAY_MS / 2)
      for (let i = 0; i < 10; i++) { const r = launchAt(now + 1000 + SPLAY_MS / 2 + i * 13, i % 2 ? 1 : -1); worst = Math.max(worst, r.gap, r.depth * 100); n++ }
      holdSplay(false, now + 2000)
      now += 5000
    }
    expect(n).toBeGreaterThanOrEqual(150)
    expect(worst).toBeLessThan(0.5)
  })

  it('from behind the ship: at its tube as the model is drawn', () => {
    const ship = new Object3D()
    ship.matrixWorld.makeRotationY(-0.4).setPosition(-35, 13, 2).multiply(new Matrix4().makeScale(0.34, 0.34, 0.34))
    brawlerDrawn.ship = ship
    shipDrive.outsideAim = true
    holdSplay(true, now)
    for (let i = 0; i < 30; i++) { const r = launchAt(now + i * 30, i % 2 ? -1 : 1, ship); expect(r.from).toBe('drawn'); expect(r.gap).toBeLessThan(0.5) }
  })

  it('slow frames (a busy phone, a software renderer) still count: drawn 2 s ago with frames 2 s apart', () => {
    swarmFrame(now - 4000); swarmFrame(now - 2000); brawlerDrawn.eyeAt = now - 2000 + 5
    const p0 = [0, 0, 0], dir = [0, 0, 0]
    brawlerLaunch([0, 0, 0], frameOf([0, 0, 1]), 1, now, p0, dir)
    expect(lastLaunchFrom).toBe('drawn')
    // The cockpit not drawn in the last two frames (the view outside now): its old frame is not used.
    swarmFrame(now - 1000); swarmFrame(now - 10); brawlerDrawn.eyeAt = now - 2000 + 5
    brawlerLaunch([0, 0, 0], frameOf([0, 0, 1]), 1, now, p0, dir)
    expect(lastLaunchFrom).toBe('sums')
  })

  it('falls back to its own sums only when the field is not drawn', () => {
    const p0 = [0, 0, 0], dir = [0, 0, 0]
    swarmFrame(now - 20); brawlerDrawn.eyeAt = now - 20
    swarmGone()
    brawlerLaunch([0, 0, 0], frameOf([0, 0, 1]), 1, now, p0, dir)
    expect(lastLaunchFrom).toBe('sums')
  })
})

describe('LAUNCH flips the launchers, and the missiles fly the pod\'s sweep out of them', () => {
  it('flips in about 0.35 s and back, its hinge at the cockpit side staying put', () => {
    expect(SPLAY_MS).toBeGreaterThanOrEqual(300); expect(SPLAY_MS).toBeLessThanOrEqual(400)
    const rest = launcherMatrix(null, 1), out = launcherMatrix(null, 1, new Matrix4(), 1)
    const tubeAt = (m: Matrix4) => new Vector3(...TUBES_LOCAL[0]).applyMatrix4(m)
    // Flipped, the middle tube's mouth is up over the mount, not out at the nose.
    expect(tubeAt(out).y).toBeGreaterThan(tubeAt(rest).y + 0.7)
    expect(tubeAt(out).z).toBeGreaterThan(tubeAt(rest).z + 1)
  })
  it("a Brawler launch leads along its tube for the pod's own sweep length; the pod's flight is as it was", () => {
    const look = shipLook(BRAWLER.id).launchFrom!
    expect(look.lead).toBe('sweep')
    const up = new Vector3(0.37, 0.91, 0.17).normalize()
    const f = frameOf([0, 0, -1])
    for (const D of [6, 20, 60]) {
      const p = new Float32Array(PATH_FLOATS)
      planFlight(p, 0, { p0: [0, 0, 0], p3: [0, 0, -D], frame: f, side: 1, launchS: 0, seed: 11 + D, lead: 'sweep', leadDir: [up.x, up.y, up.z] })
      const d = new Vector3(p[4], p[5], p[6])
      expect(d.clone().normalize().dot(up)).toBeGreaterThan(0.999)
      expect(d.length()).toBeGreaterThanOrEqual(SWEEP_MIN * (1 - DEFAULT_TUNING.lengthChaos) - 1e-6)
      expect(d.length()).toBeLessThanOrEqual(SWEEP_MAX * (1 + DEFAULT_TUNING.lengthChaos) + 1e-6)
      expect(p[26]).toBe(1)
    }
    // The pod in hand: its sweep peels back from its shoulder, no lead, no tube.
    const p = new Float32Array(PATH_FLOATS), p0: [number, number, number] = [0, 0, 0]
    launcherAt([0, 0, 0], f, 1, p0)
    planFlight(p, 0, { p0, p3: [0, 0, -30], frame: f, side: 1, launchS: 0, seed: 5 })
    expect(p[26]).toBe(0)
    expect(p[31]).toBe(0)
    expect(p[6] - p[2]).toBeGreaterThan(0)
  })
  it('the seat draws its launchers true to their shape at the screen\'s corners', () => {
    for (const place of [SEAT_UPRIGHT, SEAT_WIDE]) {
      const t = seatTrue(place)
      expect(Math.abs(t.determinant())).toBeLessThan(1)
      expect(Math.abs(t.determinant())).toBeGreaterThan(0.3)
    }
  })
  it('its volley spreads wider than the pod\'s', () => {
    expect(shipLook(BRAWLER.id).launchFrom!.scatter).toBeGreaterThan(1.4)
  })
})

describe('the gatling, round 9', () => {
  it('a fifth the rounds, a coil half a gibson across, tracers four times as fast', () => {
    expect(ROUNDS_SHARE).toBe(0.1)
    expect(roundsFor(1, 8)).toBe(1)
    expect(GATLING_COIL.across).toBe(0.5)
    expect(GATLING_TRACER_S).toBeCloseTo(0.08 / 4, 9)
  })
})

describe('the throttle never stays stuck', () => {
  const ease = () => useShip.getState().ease
  beforeEach(() => { useShip.setState({ seated: BRAWLER, step: 0, burn: false, reverse: false, ease: 0 }) })
  afterEach(() => { shipKeysReleased(1e7); useShip.setState({ seated: null, step: 0, burn: false, reverse: false, ease: 0 }) })
  const run = (from: number, to: number) => { for (let t = from; t <= to; t += 16) bandFrame(t) }

  it('W held ramps up to the first step', () => {
    throttleUp(1000)
    run(1000, 1000 + BRAWLER.analog!.lockMs + 50)
    expect(useShip.getState().step).toBe(1)
  })
  it('W and Shift held, W let go, then Shift: the lever springs back to 0', () => {
    throttleUp(1000); run(1000, 1700)
    holdBurn(true, 1700); run(1700, 2000)
    throttleUpLet(2000); run(2000, 2300)
    holdBurn(false, 2300); run(2300, 2300 + BRAWLER.analog!.springMs + 50)
    expect(ease()).toBe(0)
    expect(useShip.getState().step).toBe(0)
  })
  it('Shift first, then W, W let go, then Shift: back to 0', () => {
    holdBurn(true, 1000); throttleUp(1100); run(1000, 1600)
    throttleUpLet(1600); holdBurn(false, 1700); run(1600, 1700 + BRAWLER.analog!.springMs + 50)
    expect(ease()).toBe(0)
  })
  it('W, then S held and let go: back to 0', () => {
    throttleUp(1000); run(1000, 1500); throttleUpLet(1500)
    holdReverse(true, 1510); holdReverse(false, 1600); run(1500, 1600 + BRAWLER.analog!.springMs + 50)
    expect(ease()).toBe(0)
  })
  it('keys gone unheard (the window lost focus): W, Shift and S let go, the lever springs back', () => {
    throttleUp(1000); holdBurn(true, 1200); run(1000, 1500)
    shipKeysReleased(1500); run(1500, 1500 + BRAWLER.analog!.springMs + 50)
    expect(useShip.getState().burn).toBe(false)
    expect(ease()).toBe(0)
  })
})

describe('the sounds pan to the screen\'s side', () => {
  it('a point on the frame\'s R is on the right, or on the left where the field is drawn mirrored', () => {
    const f = frameOf([0, 0, -1])
    const p = [f.R[0] * 5, f.R[1] * 5, f.R[2] * 5 - 5]
    expect(panOf(p, [0, 0, 0], f, 1)).toBeGreaterThan(0.5)
    expect(panOf(p, [0, 0, 0], f, -1)).toBeLessThan(-0.5)
  })
})

describe('the bars to the pods are gone, the fin stays', () => {
  it('no hull triangle stands in either bar\'s box; the fin\'s middle is still there', () => {
    const h = brawlerPart('hull')!
    let inBox = 0, fin = 0
    for (let t = 0; t < h.tris; t++) {
      let all = true, mid = true
      for (let j = 0; j < 3; j++) {
        const x = Math.abs(h.pos[t * 9 + j * 3]), y = h.pos[t * 9 + j * 3 + 1], z = h.pos[t * 9 + j * 3 + 2]
        if (x < POD_BAR.x[0] || x > POD_BAR.x[1] || y < POD_BAR.y[0] || y > POD_BAR.y[1] || z < POD_BAR.z[0] || z > POD_BAR.z[1]) all = false
        if (x > 0.17 || y < 1.9) mid = false
      }
      if (all) inBox++
      if (mid) fin++
    }
    expect(inBox).toBe(0)
    expect(fin).toBeGreaterThan(0)
    expect(h.tris).toBe((packed as unknown as { PARTS: { hull: { tris: number } } }).PARTS.hull.tris - 24)
  })
})

describe('the landing marks', () => {
  it('one a missile, never gathered, half strength', () => {
    expect(MARK_INK).toBe(0.5)
    expect('gatherMarks' in marks).toBe(false)
  })
})
