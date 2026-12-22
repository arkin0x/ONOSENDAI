/**
 * wellInside.test.ts - the dark swirl over the picture says that you are inside a gravity well's core (GravityWells.tsx;
 * owner, 2026-12-18), and not that VIEW's camera behind you is: looking up on a core takes it under the surface.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { followCam } from '../followCam'
import { youInside } from '../GravityWells'

const centre = new Vector3(0, -4, 0)
/** VIEW behind you, you at `y`. */
const behind = (y: number): void => { followCam.applied = true; followCam.eye.set(0, y, 0) }
afterEach(() => { followCam.applied = false })

describe('inside a core', () => {
  it('is where you are in first person and in a free VIEW: the camera\'s own place decides, as before', () => {
    expect(youInside(centre, 4)).toBe(true)
  })
  it('is not when you stand on it and VIEW\'s camera behind you is under its surface', () => {
    behind(0.875)
    expect(youInside(centre, 4)).toBe(false)
    // On the largest core your eye is a hair over the surface, for its size.
    behind(28.875)
    expect(youInside(centre, 32)).toBe(false)
  })
  it('is when you are in it yourself, VIEW behind you or not', () => {
    behind(-1)
    expect(youInside(centre, 4)).toBe(true)
  })
})
