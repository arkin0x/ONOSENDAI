/**
 * shipAttitude.test.ts - a ship that flies is one whole attitude (store/shipAttitude.ts; owner, 2026-12-31: "while in a
 * ship we should have a full Quaternion based rotation approach so that you can rotate all the way around fully upside
 * down and you aren't capped at looking straight up or straight down").
 *
 * Cyberspace is left-handed (lib/space.ts): right = up x nose. In every case, upright, nose straight up, upside down
 * and rolled on its side: a turn left turns the ship to its OWN left and the picture (scene/orbitRoll.ts, the canonical
 * view) to the screen's left; a turn down tips the nose toward its own belly and the picture down. A full loop and a
 * full roll come back where they started with no limit on the way; out of the seat you stand upright; RIGHT SHIP rights
 * it, the heading kept.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import type { ViewAxes } from '../../lib/space'
import { clearWalkLook, faceWalkToward, takeWalkFace } from '../../lib/walkLook'
import { walkFacing } from '../../lib/walkEye'
import { orbitCamera, unOrbitCamera } from '../../scene/orbitRoll'
import {
  RIGHT_SHIP_S, RIGHT_SHIP_TILT, resetShipAttForTest, shipAtt, shipAttAim, shipAttBegin, shipAttEnd, shipAttFollow, shipAttRotate, shipAttStep,
  shipRightStart, shipRighting, shipTilt, shipTurn,
} from '../shipAttitude'
import { ctrlTap, rightShip, rightShipFrame, useRightShip } from '../rightShip'

type V3 = [number, number, number]
const UP = { axis: 'y', dir: 1 } as const
/** The canonical view's axes (lib/space.ts canonicalQuaternion): render z is cyberspace -z. */
const CANON: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const v = (a: ArrayLike<number>): V3 => [a[0], a[1], a[2]]

/** Facing -Z, upright: right is -X (left-handed). */
function upright(): void {
  expect(shipAttBegin({ x: 0, y: 0, z: -1 }, { x: -1, y: 0, z: 0 }, UP)).toBe(true)
}

/** The camera as the ship draws it (scene/orbitRoll.ts), canonical view. */
function drawn(): Quaternion {
  const cam = new PerspectiveCamera()
  unOrbitCamera(cam)
  expect(orbitCamera(cam, CANON, new Quaternion(), 0)).toBe(true)
  const q = cam.quaternion.clone()
  unOrbitCamera(cam)
  return q
}
/** Where the drawn camera looks after, in its frame before: x below 0 is the screen's left, y below 0 down. */
const onScreen = (before: Quaternion, after: Quaternion): Vector3 => new Vector3(0, 0, -1).applyQuaternion(after).applyQuaternion(before.clone().invert())

beforeEach(() => { resetShipAttForTest(); clearWalkLook(); faceWalkToward(null); walkFacing.valid = false })
afterEach(() => { resetShipAttForTest(); clearWalkLook(); walkFacing.valid = false })

describe('one attitude: right = up x nose, and walkFacing is it', () => {
  it('begins as you looked, upright on the walk\'s up, and writes the walk\'s facing', () => {
    upright()
    expect(v(shipAtt.up)).toEqual([0, 1, 0].map((x) => expect.closeTo(x, 9)))
    expect(dot(cross(shipAtt.up, shipAtt.nose), shipAtt.right)).toBeCloseTo(1, 9)
    expect(walkFacing.forward.z).toBeCloseTo(-1, 9)
    expect(walkFacing.right.x).toBeCloseTo(-1, 9)
  })

  it('the picture\'s right is the ship\'s right, its up the ship\'s up', () => {
    upright()
    shipTurn(0.4, -0.9, 1.3)
    const q = drawn()
    const r = new Vector3(1, 0, 0).applyQuaternion(q), u = new Vector3(0, 1, 0).applyQuaternion(q)
    expect(dot([r.x, r.y, -r.z], shipAtt.right)).toBeCloseTo(1, 6)
    expect(dot([u.x, u.y, -u.z], shipAtt.up)).toBeCloseTo(1, 6)
  })

  it('a facing written by something else (a stager, a test steering the old way) is taken up, upright', () => {
    upright()
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: -1 }
    shipAttFollow(UP)
    expect(v(shipAtt.nose)[0]).toBeCloseTo(1, 9)
    expect(shipAtt.up[1]).toBeCloseTo(1, 9)
    // And its own facing is never mistaken for another's.
    shipTurn(0.3, 0.2)
    const n = v(shipAtt.nose)
    shipAttFollow(UP)
    expect(dot(shipAtt.nose, n)).toBeCloseTo(1, 12)
  })
})

describe('no limit: a full loop, upside down, a full roll', () => {
  it('pitching up all the way round: straight up at 90, upside down at 180, home at 360', () => {
    upright()
    for (let i = 1; i <= 360; i++) {
      shipTurn(0, -(Math.PI / 180))
      if (i === 90) expect(shipAtt.nose[1]).toBeCloseTo(1, 6)
      if (i === 180) { expect(shipAtt.up[1]).toBeCloseTo(-1, 6); expect(shipAtt.nose[2]).toBeCloseTo(1, 6) }
      if (i === 270) expect(shipAtt.nose[1]).toBeCloseTo(-1, 6)
    }
    expect(shipAtt.nose[2]).toBeCloseTo(-1, 6)
    expect(shipAtt.up[1]).toBeCloseTo(1, 6)
  })

  it('rolling all the way round comes home, the nose never moving', () => {
    upright()
    for (let i = 1; i <= 360; i++) {
      shipTurn(0, 0, Math.PI / 180)
      expect(shipAtt.nose[2]).toBeCloseTo(-1, 9)
      if (i === 90) expect(shipAtt.up[0]).toBeCloseTo(-1, 6)
      if (i === 180) expect(shipAtt.up[1]).toBeCloseTo(-1, 6)
    }
    expect(shipAtt.up[1]).toBeCloseTo(1, 6)
  })

  const cases: Array<[string, () => void]> = [
    ['upright', () => {}],
    ['nose straight up', () => shipTurn(0, -Math.PI / 2)],
    ['upside down (half a loop)', () => shipTurn(0, -Math.PI)],
    ['upside down (half a roll)', () => shipTurn(0, 0, Math.PI)],
    ['rolled onto its side', () => shipTurn(0, 0, Math.PI / 2)],
    ['nose straight down', () => shipTurn(0, Math.PI / 2)],
  ]
  for (const [what, set] of cases) {
    it(`${what}: a turn left goes to its own left and the screen's left; right, right; down tips toward its belly and down on screen`, () => {
      upright()
      set()
      for (const sign of [-1, 1]) {
        const right = v(shipAtt.right), q0 = drawn()
        shipTurn(sign * 0.2, 0)
        expect(Math.sign(dot(shipAtt.nose, right))).toBe(sign)
        expect(Math.abs(dot(shipAtt.nose, right))).toBeGreaterThan(0.1)
        expect(Math.sign(onScreen(q0, drawn()).x)).toBe(sign)
        shipTurn(-sign * 0.2, 0)
      }
      const up = v(shipAtt.up), q0 = drawn()
      shipTurn(0, 0.2)
      expect(dot(shipAtt.nose, up)).toBeLessThan(-0.1)
      expect(onScreen(q0, drawn()).y).toBeLessThan(-0.1)
      // The walk's facing (what the thrusters push along) follows: its right is the ship's.
      expect(dot([walkFacing.right.x, walkFacing.right.y, walkFacing.right.z], shipAtt.right)).toBeCloseTo(1, 9)
    })
  }
})

describe('out of the seat: standing upright', () => {
  it('from upside down: upright on the walk\'s up, facing the nose laid flat', () => {
    upright()
    shipTurn(0.5, 0, Math.PI)
    const flat = v(shipAtt.nose)
    flat[1] = 0
    shipAttEnd(UP)
    expect(shipAtt.on).toBe(false)
    const along = takeWalkFace(CANON)
    expect(along).not.toBeNull()
    // The rig's along is back from the eye: the facing is its opposite, render z flipped back to cyberspace.
    const f: V3 = [-along![0], -along![1], along![2]]
    expect(f[1]).toBeCloseTo(0, 9)
    expect(dot(f, flat) / Math.hypot(...flat)).toBeCloseTo(1, 6)
  })

  it('with the nose straight up: facing the way its top was', () => {
    upright()
    shipTurn(0, -Math.PI / 2)
    const top = v(shipAtt.up)
    shipAttEnd(UP)
    const along = takeWalkFace(CANON)!
    expect(dot([-along[0], -along[1], along[2]], top)).toBeCloseTo(1, 6)
  })
})

describe('turned whole (a well\'s pull swinging the nose round with the path)', () => {
  it('nose, up and right all turn about the axis, and the walk\'s facing with them', () => {
    upright()
    shipTurn(0, 0, 0.7)
    const up0 = v(shipAtt.up)
    shipAttRotate([0, 1, 0], 0.3)
    // About +Y by 0.3 (k x v): -Z swings toward -X.
    expect(shipAtt.nose[0]).toBeCloseTo(-Math.sin(0.3), 9)
    expect(shipAtt.up[1]).toBeCloseTo(up0[1], 9)
    expect(dot(cross(shipAtt.up, shipAtt.nose), shipAtt.right)).toBeCloseTo(1, 9)
    expect(walkFacing.forward.x).toBeCloseTo(shipAtt.nose[0], 12)
  })
})

it('getting out with a facing already asked (the work pad\'s) keeps that one', () => {
  upright()
  faceWalkToward({ x: 1, y: 0, z: 0 })
  shipAttEnd(UP)
  const along = takeWalkFace(CANON)!
  expect(-along[0]).toBeCloseTo(1, 9)
})

describe('RIGHT SHIP (owner, 2026-12-31)', () => {
  function settle(): void { for (let t = 0; t < RIGHT_SHIP_S + 0.1; t += 1 / 60) shipAttStep(1 / 60) }

  it('rights it to the world\'s up over 0.8 s, the heading kept, eased all the way', () => {
    upright()
    shipTurn(0.6, -0.4, 2.2)
    const flat = v(shipAtt.nose)
    flat[1] = 0
    const k = Math.hypot(...flat)
    expect(shipTilt(UP)).toBeGreaterThan(RIGHT_SHIP_TILT)
    expect(shipRightStart(UP)).toBe(true)
    shipAttStep(RIGHT_SHIP_S / 2)
    expect(shipRighting()).toBe(true)
    const mid = shipTilt(UP)
    expect(mid).toBeGreaterThan(0.05)
    shipAttStep(RIGHT_SHIP_S / 2 + 0.01)
    expect(shipRighting()).toBe(false)
    expect(shipAtt.up[1]).toBeCloseTo(1, 6)
    expect(dot(shipAtt.nose, flat) / k).toBeCloseTo(1, 6)
  })

  it('from exactly upside down after half a loop (a half turn about the nose): upright', () => {
    upright()
    for (let i = 0; i < 60; i++) shipTurn(0, -Math.PI / 60)
    expect(shipAtt.up[1]).toBeCloseTo(-1, 6)
    expect(shipRightStart(UP)).toBe(true)
    shipAttStep(RIGHT_SHIP_S / 2)
    expect(Math.abs(shipAtt.up[1])).toBeLessThan(0.5)
    settle()
    expect(shipAtt.up[1]).toBeCloseTo(1, 6)
  })

  it('with the nose straight up or down, the belly\'s way is the heading', () => {
    for (const pitch of [-Math.PI / 2, Math.PI / 2]) {
      upright()
      shipTurn(0, pitch)
      const belly = v(shipAtt.up).map((x) => -x)
      shipRightStart(UP)
      settle()
      expect(shipAtt.up[1]).toBeCloseTo(1, 6)
      expect(dot(shipAtt.nose, belly)).toBeCloseTo(1, 6)
    }
  })

  it('a turn on the way to the button (the mouse or the finger reaching it) does not stop it', () => {
    upright()
    shipTurn(0, 0, 2)
    shipRightStart(UP)
    shipAttStep(0.1)
    shipTurn(0.01, 0.005)
    expect(shipRighting()).toBe(true)
    settle()
    expect(shipAtt.up[1]).toBeCloseTo(1, 6)
  })

  it('the button shows only while it is more than 15 degrees off upright, never while righting, and rightShip rights it', () => {
    rightShipFrame(UP)
    expect(useRightShip.getState().shows).toBe(false)
    upright()
    shipTurn(0, 0, 0.2)
    rightShipFrame(UP)
    expect(useRightShip.getState().shows).toBe(false)
    shipTurn(0, 0, 0.2)
    rightShipFrame(UP)
    expect(useRightShip.getState().shows).toBe(true)
    expect(rightShip(UP)).toBe(true)
    rightShipFrame(UP)
    expect(useRightShip.getState().shows).toBe(false)
    settle()
    rightShipFrame(UP)
    expect(useRightShip.getState().shows).toBe(false)
    expect(shipAtt.up[1]).toBeCloseTo(1, 6)
  })

  it('no ship, nothing to right', () => {
    expect(rightShip(UP)).toBe(false)
    expect(shipRightStart(UP)).toBe(false)
  })
})

describe('pointed by a facing asked (getting in, back from the work pad)', () => {
  it('aims along it upright, even from upside down', () => {
    upright()
    shipTurn(0, 0, Math.PI)
    shipAttAim([1, -0.2, 0], UP)
    expect(shipAtt.up[1]).toBeGreaterThan(0.9)
    expect(shipAtt.nose[0]).toBeGreaterThan(0.95)
  })
})

describe('RIGHT SHIP on Ctrl tapped alone (owner, 2026-12-31)', () => {
  const k = (code: string, more: Partial<{ altKey: boolean; metaKey: boolean; shiftKey: boolean; repeat: boolean }> = {}) => ({ code, altKey: false, metaKey: false, shiftKey: false, ...more })
  it('fires on Ctrl down and up with nothing between, held or tapped, either Ctrl', () => {
    let n = 0
    const t = ctrlTap(() => { n++ })
    t.down(k('ControlLeft')); t.up(k('ControlLeft'))
    t.down(k('ControlRight')); t.down(k('ControlRight', { repeat: true })); t.up(k('ControlRight'))
    expect(n).toBe(2)
  })
  it('never for Ctrl+W, Ctrl+R, Ctrl+C, a Ctrl+click, Ctrl with Shift, Alt or Cmd, or after focus went', () => {
    let n = 0
    const t = ctrlTap(() => { n++ })
    for (const code of ['KeyW', 'KeyR', 'KeyC']) { t.down(k('ControlLeft')); t.down(k(code)); t.up(k(code)); t.up(k('ControlLeft')) }
    t.down(k('ControlLeft')); t.other(); t.up(k('ControlLeft'))
    t.down(k('ControlLeft', { shiftKey: true })); t.up(k('ControlLeft'))
    t.down(k('ControlLeft', { altKey: true })); t.up(k('ControlLeft'))
    t.down(k('ControlLeft', { metaKey: true })); t.up(k('ControlLeft'))
    expect(n).toBe(0)
  })
  it('never while typing in a field', () => {
    let n = 0
    const t = ctrlTap(() => { n++ })
    const was = (globalThis as { document?: unknown }).document
    ;(globalThis as { document?: unknown }).document = { activeElement: { tagName: 'INPUT' } }
    try { t.down(k('ControlLeft')); t.up(k('ControlLeft')) } finally { (globalThis as { document?: unknown }).document = was }
    expect(n).toBe(0)
  })
})
