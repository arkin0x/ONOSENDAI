/**
 * flareFrames.test.ts - a beacon flare's plume asks for every frame only
 * while it is near enough to read and on screen (review of #1250, B1): one
 * anywhere else in the sector never keeps a phone rendering for its ten
 * minutes.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Matrix4, PerspectiveCamera } from 'three'
import { dropPlume, flaresAnimating, notePlume, plumeOnScreen, resetPlumeFramesForTest } from '../flareFrames'
import { PLUME_NEAR, plumeShown, within } from '../../lib/flare/flareView'

afterEach(() => resetPlumeFramesForTest())

describe('when a plume asks for frames', () => {
  const anchor = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n }

  it('never for a plume drawn in the sector but out of reach, even on screen', () => {
    // A million gibsons off: the same sector (its plume is drawn), far past PLUME_NEAR.
    const far = { x: anchor.x + 1_000_000n, y: anchor.y, z: anchor.z }
    expect(plumeShown(far, 0, anchor, 0)).toBe(true)
    notePlume('far', within(far, anchor), true)
    expect(flaresAnimating()).toBe(false)
  })

  it('never for a near plume off screen', () => {
    const near = { x: anchor.x + 40n, y: anchor.y, z: anchor.z }
    notePlume('near', within(near, anchor), false)
    expect(flaresAnimating()).toBe(false)
  })

  it('while a near plume is on screen, and no longer once it leaves the screen or is not drawn', () => {
    const near = { x: anchor.x + PLUME_NEAR - 1n, y: anchor.y, z: anchor.z }
    notePlume('a', within(near, anchor), true)
    expect(flaresAnimating()).toBe(true)
    notePlume('a', true, false)
    expect(flaresAnimating()).toBe(false)
    notePlume('a', true, true)
    dropPlume('a')
    expect(flaresAnimating()).toBe(false)
  })

  it('reads on screen from the camera: ahead yes, behind or far to the side no', () => {
    const cam = new PerspectiveCamera(50, 390 / 844, 0.1, 100_000)
    cam.position.set(0, 0, 0)
    cam.lookAt(0, 0, -1)
    cam.updateMatrixWorld()
    const at = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z)
    expect(plumeOnScreen(at(0, -50, -300), cam)).toBe(true)
    expect(plumeOnScreen(at(0, -50, 300), cam)).toBe(false)
    expect(plumeOnScreen(at(5000, -50, -300), cam)).toBe(false)
    // Its column rising into view from below the screen counts.
    expect(plumeOnScreen(at(0, -200, -300), cam)).toBe(true)
  })
})
