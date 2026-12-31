/**
 * livePlace.test.ts - a live body stands on its feet along its own up: on a Mossweave wall or ceiling and on a gravity
 * well's curve it is lifted out from the surface, never into it, and an UPRIGHT shape and a Cyber Hornet are laid
 * flat across that up.
 */
import { describe, expect, it } from 'vitest'
import { Group, Quaternion, Vector3 } from 'three'
import { viewAxes } from '../../../lib/space'
import { facing, type Vec3 } from '../../../lib/live/turn'
import type { Drawn } from '../../../lib/live/viewer'
import { LivePlace, liveTurn } from '../livePlace'

const axes = viewAxes(new Quaternion())
const origin = { x: 0n, y: 0n, z: 0n }
const body = (up: Vec3, look: Vec3 = [0, 0, 1]): Drawn => ({ origin, x: 0.5, y: 0.5, z: 0.5, turn: facing(look, up, null, [0, 0, 0, 1]), up, mode: 0, item: '', itemSize: 1, ship: null, shipSize: 0, size: 1, opacity: 1, live: 1, source: 'live', cut: false, blending: false })
/** Where it is drawn, from the middle of its cell, in Cyberspace axes (the view unturned: render +Z is Cyberspace -Z). */
const placed = (up: Vec3, lift = 0.5): Vec3 => {
  const g = new Group()
  new LivePlace().put(g, body(up), { center: [0, 0, 0], position: origin, scaleExp: 0, axes, lift, drop: 0 })
  return [g.position.x, g.position.y, -g.position.z]
}

describe('a live body on its feet', () => {
  it('on the floor, lifted up +Y as ever', () => {
    const [x, y, z] = placed([0, 1, 0])
    expect([x, y, z].map((n) => +n.toFixed(6))).toEqual([0, 0.5, 0])
  })
  it('on a Mossweave wall, out from the wall; on a ceiling, down from it; on a well, along its curve', () => {
    for (const up of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0.6, 0.8, 0]] as Vec3[]) {
      const at = placed(up)
      at.forEach((n, i) => expect(n, JSON.stringify(up)).toBeCloseTo(up[i] * 0.5, 6))
    }
  })
  it('UPRIGHT on a wall stands along the wall\'s up, facing across it, however far up they look', () => {
    const q = liveTurn(facing([0, 0.9, 0.44], [1, 0, 0], null, [0, 0, 0, 1]), axes, 'upright', new Quaternion(), [1, 0, 0])
    const top = new Vector3(0, 1, 0).applyQuaternion(q), back = new Vector3(0, 0, 1).applyQuaternion(q)
    expect(top.x).toBeCloseTo(1, 6)
    expect(Math.abs(back.x)).toBeLessThan(1e-6)
  })
  it('without an up, UPRIGHT turns about your view\'s up as before', () => {
    const q = liveTurn(facing([0, 0.6, 0.8], [0, 1, 0], null, [0, 0, 0, 1]), axes, 'upright', new Quaternion())
    expect(new Vector3(0, 1, 0).applyQuaternion(q).y).toBeCloseTo(1, 6)
  })
})
