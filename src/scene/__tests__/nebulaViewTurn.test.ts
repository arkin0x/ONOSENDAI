/**
 * nebulaViewTurn.test.ts - the nebula's far levels stay where they are in the world when the view turns
 * (scene/viewTurnUpright.ts laidTurn, scene/TerrainNebula.tsx).
 *
 * A far level's cloud is laid out along the axes of the view it was asked under, off the frame. When the view turns
 * onto a Mossweave face the levels on screen are still the old view's until the new ones arrive; drawn as laid, the far
 * cloud stood a quarter turn off from the world meanwhile and went back in one frame. This cannot be read off where a
 * level's mesh stands (a level is laid again about a new middle as you walk, its puffs moved the other way), so it is
 * shown here: every puff of a level laid for one view, turned by laidTurn, is where that same place in the world is
 * drawn under the other view. Every pair of the 24 ways a view can stand.
 */
import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import type { AxisDirection, ViewAxes } from '../../lib/space'
import { laidTurn } from '../viewTurnUpright'
import { farLevelPlace } from '../TerrainNebula'

type Axis = 'x' | 'y' | 'z'
const AX: Axis[] = ['x', 'y', 'z']
const vec = (a: AxisDirection): Vector3 => new Vector3(a.axis === 'x' ? a.dir : 0, a.axis === 'y' ? a.dir : 0, a.axis === 'z' ? a.dir : 0)

/** Every way a view can stand: right and up any two different axes either way, out their cross. */
function everyView(): ViewAxes[] {
  const out: ViewAxes[] = []
  for (const r of AX) for (const u of AX) for (const rd of [1, -1] as const) for (const ud of [1, -1] as const) {
    if (r === u) continue
    const right: AxisDirection = { axis: r, dir: rd }, up: AxisDirection = { axis: u, dir: ud }
    const o = vec(right).cross(vec(up))
    const axis = AX.find((a) => o[a] !== 0)!
    out.push({ right, up, out: { axis, dir: o[axis] > 0 ? 1 : -1 } })
  }
  return out
}

/** The place in the world (by cyberspace axis) of what is drawn at `r` under `axes`, and back. */
const toWorld = (axes: ViewAxes, r: Vector3): Record<Axis, number> => {
  const w = { x: 0, y: 0, z: 0 }
  ;[axes.right, axes.up, axes.out].forEach((a, i) => { w[a.axis] = r.getComponent(i) * a.dir })
  return w
}
const drawn = (axes: ViewAxes, w: Record<Axis, number>): Vector3 => new Vector3(w[axes.right.axis] * axes.right.dir, w[axes.up.axis] * axes.up.dir, w[axes.out.axis] * axes.out.dir)

describe('a far level of the nebula laid out for another view', () => {
  const views = everyView()
  const puffs = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(3, -7, 11), new Vector3(-0.5, 20, -4)]

  it('there are 24 ways a view can stand', () => {
    expect(views).toHaveLength(24)
  })

  it('laid for the view as it is: no turn at all', () => {
    for (const v of views) expect(laidTurn(v, v, new Quaternion()).angleTo(new Quaternion())).toBeCloseTo(0, 9)
  })

  it('laid for any other view: every puff is drawn where its place in the world is under the view as it now is', () => {
    for (const laid of views) for (const now of views) {
      const q = laidTurn(laid, now, new Quaternion())
      for (const p of puffs) expect(p.clone().applyQuaternion(q).distanceTo(drawn(now, toWorld(laid, p)))).toBeLessThan(1e-9)
    }
  })

  it('a floor to a wall (up from +y to -z): a quarter turn, where drawn as laid the cloud would stand a quarter turn off', () => {
    const floor: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
    const wall: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'z', dir: -1 }, out: { axis: 'y', dir: 1 } }
    expect(laidTurn(floor, wall, new Quaternion()).angleTo(new Quaternion())).toBeCloseTo(Math.PI / 2, 9)
  })
})

describe('a far level as the scene places it (TerrainNebula.tsx farLevelPlace)', () => {
  const centre = { x: 1000n, y: 2000n, z: 3000n }
  const win = { right: 1, up: 2, out: 3 }

  it('laid for the view now drawn: no turn; laid for another: turned by laidTurn, about its own middle', () => {
    const views = everyView()
    const now = views[0]
    const same = farLevelPlace({ centre, axes: now }, { centre, axes: now, scaleExp: 0 }, win)
    expect(same.quaternion.angleTo(new Quaternion())).toBeCloseTo(0, 9)
    expect(same.position).toEqual([1, 2, 3])
    let turned = 0
    for (const laid of views) {
      const place = farLevelPlace({ centre, axes: laid }, { centre, axes: now, scaleExp: 0 }, win)
      expect(place.quaternion.angleTo(laidTurn(laid, now, new Quaternion()))).toBeCloseTo(0, 9)
      if (place.quaternion.angleTo(new Quaternion()) > 1) turned++
    }
    // Every other view is a quarter turn or more away.
    expect(turned).toBe(views.length - 1)
  })
})
