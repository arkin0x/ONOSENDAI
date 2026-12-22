/**
 * labelHudFade.test.ts - a scene label's box on screen (scene/WorldLabel.tsx screenBoxOf), the box its fade against
 * the HUD is decided from (lib/labelClear.ts): where a laid-out line stands in CSS pixels, its lines together, faded
 * lines measured too (so one that gave way can tell when it is clear), and nothing for a line not yet laid out or
 * behind the eye.
 */

import { describe, expect, it } from 'vitest'
import { Object3D, PerspectiveCamera } from 'three'
import { screenBoxOf } from '../WorldLabel'
import { meetsHud } from '../../lib/labelClear'

/** A text line laid out as troika lays one out: its block in its own units, `w` wide and 1 high, about its middle left. */
function line(x: number, y: number, z: number, w: number, scale: number, visible = true): Object3D {
  const o = new Object3D() as Object3D & { textRenderInfo: { blockBounds: number[] } }
  o.textRenderInfo = { blockBounds: [0, -0.5, w, 0.5] }
  o.position.set(x, y, z)
  o.scale.setScalar(scale)
  o.visible = visible
  o.updateMatrixWorld(true)
  return o
}

const size = { width: 640, height: 360, left: 0, top: 0 }
function camera(): PerspectiveCamera {
  const c = new PerspectiveCamera(60, size.width / size.height, 0.1, 1000)
  c.position.set(0, 0, 10)
  c.lookAt(0, 0, 0)
  c.updateMatrixWorld(true)
  return c
}

describe('a scene label\'s box on screen', () => {
  it('stands where its line is drawn: a line at the middle of the view starts at the screen\'s middle', () => {
    const box = screenBoxOf([line(0, 0, 0, 4, 0.5)], camera(), size)!
    expect(box.left).toBeCloseTo(320, 0)
    expect((box.top + box.bottom) / 2).toBeCloseTo(180, 0)
    expect(box.right).toBeGreaterThan(box.left)
  })

  it('spans all its lines, faded ones too, and none not laid out', () => {
    const a = line(0, 0, 0, 2, 0.5)
    const b = line(0, -1, 0, 6, 0.5, false)
    const blank = new Object3D()
    const one = screenBoxOf([a], camera(), size)!
    const both = screenBoxOf([a, b, blank, null], camera(), size)!
    expect(both.right).toBeGreaterThan(one.right)
    expect(both.bottom).toBeGreaterThan(one.bottom)
    expect(screenBoxOf([blank, null], camera(), size)).toBeNull()
  })

  it('has no box behind the eye', () => {
    expect(screenBoxOf([line(0, 0, 20, 2, 0.5)], camera(), size)).toBeNull()
  })

  it('meets a HUD box it is drawn against (a row at the bottom right) and not one across the screen', () => {
    const c = camera()
    const box = screenBoxOf([line(4, -2.4, 0, 3, 0.4)], c, size)!
    const corner = { box: { left: box.left - 20, top: box.top - 4, right: 640, bottom: 360 } }
    const far = { box: { left: 0, top: 0, right: 100, bottom: 60 } }
    expect(meetsHud(box, [corner])).toBe(true)
    expect(meetsHud(box, [far])).toBe(false)
  })
})

describe('measured every frame without garbage', () => {
  it('writes the box into the one it is given, and gives that same box back', () => {
    const out = { left: 0, top: 0, right: 0, bottom: 0 }
    const lines = [line(0, 0, 0, 4, 0.5), null, null]
    const got = screenBoxOf(lines, camera(), size, out)
    expect(got).toBe(out)
    expect(out.left).toBeCloseTo(320, 0)
    expect(screenBoxOf([null, null, null], camera(), size, out)).toBeNull()
  })
})
