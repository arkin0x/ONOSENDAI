/**
 * panelPose.test.ts - the held launch panel held as the hammer is (owner, 2026-12-17): one rest pose at every size,
 * up and turned toward you while LAUNCH is held, back down when it is let go, with the hammer's easing.
 * scripts/swarm-panel-layout.mjs checks the light and the switch against the real app's buttons.
 */

import { describe, expect, it } from 'vitest'
import { CANCEL_MS } from '../../blueprint/hammerAnim'
import {
  DROP_MS, LIFT_MS, POD_LIFTED, POD_REST, SIZE_MAX, SIZE_MIN, liftAt, liftMoving, liftToward, narrowness, newLift, podPlace, podPose, podSize, podSpot,
} from '../panelPose'

const HALF_TAN = Math.tan((40 * Math.PI) / 360)

describe('the launch panel held as the hammer is', () => {
  const fromCorner = (pose: typeof POD_REST, w: number, h: number): [number, number] => { const [x, y] = podSpot(pose, w, h); return [w - x, h - y] }

  it('rests in the same place relative to the bottom right corner at every width from NARROW_TO of the height: a resize never moves it', () => {
    for (const w of [765, 884, 1100, 1101, 1440, 1600, 2560]) expect(fromCorner(POD_REST, w, 900)).toEqual(fromCorner(POD_REST, 1440, 900))
  })

  it('narrower than that, it slides a little higher, smoothly: no step anywhere from 360 to 1600 wide, at rest or lifted', () => {
    for (const pose of [POD_REST, POD_LIFTED]) {
      let last = fromCorner(pose, 360, 900)
      for (let w = 361; w <= 1600; w++) {
        const now = fromCorner(pose, w, 900)
        expect(Math.abs(now[0] - last[0])).toBeLessThan(0.01)
        expect(Math.abs(now[1] - last[1])).toBeLessThan(1)
        last = now
      }
    }
    expect(narrowness(390, 844)).toBe(1)
    expect(narrowness(884, 925)).toBe(0)
    expect(fromCorner(POD_REST, 390, 900)[1]).toBeGreaterThan(fromCorner(POD_REST, 884, 900)[1])
  })

  it('changes smoothly with the height, with no steps: its size is a share of the height, held between SIZE_MIN and SIZE_MAX', () => {
    let last = podSize(POD_REST, 300)
    expect(last).toBe(SIZE_MIN)
    for (let h = 301; h <= 1600; h++) {
      const s = podSize(POD_REST, h)
      expect(s - last).toBeGreaterThanOrEqual(0)
      expect(s - last).toBeLessThan(0.5)
      last = s
    }
    expect(last).toBe(SIZE_MAX)
  })

  it('lands its middle on podSpot, at podSize, for a camera looking down -z', () => {
    const w = 390, h = 844, bleed = 16, depth = 3
    const p = podPlace(POD_REST, w, h, bleed, HALF_TAN, depth, { x: 0, y: 0, z: 0, scale: 0 })
    const ch = h + 2 * bleed, cw = w + 2 * bleed
    const perUnit = ch / (2 * depth * HALF_TAN)
    const [sx, sy] = podSpot(POD_REST, w, h)
    expect(p.z).toBe(-depth)
    expect(cw / 2 + p.x * perUnit - bleed).toBeCloseTo(sx, 6)
    expect(ch / 2 - p.y * perUnit - bleed).toBeCloseTo(sy, 6)
    expect(p.scale * perUnit).toBeCloseTo(podSize(POD_REST, h), 6)
  })

  it('lifted: higher, a little larger, turned more toward you but never square to the screen', () => {
    expect(POD_LIFTED.up).toBeGreaterThan(POD_REST.up)
    expect(POD_LIFTED.size).toBeGreaterThan(POD_REST.size)
    expect(Math.abs(POD_LIFTED.pitch)).toBeLessThan(Math.abs(POD_REST.pitch))
    expect(Math.abs(POD_LIFTED.pitch)).toBeGreaterThan(0.2)
    const mid = podPose(0.5, { ...POD_REST })
    expect(mid.up).toBeCloseTo((POD_REST.up + POD_LIFTED.up) / 2, 9)
  })

  it('comes up with a small overshoot and settles; goes down in the hammer\'s let-go time', () => {
    const t = newLift()
    expect(liftAt(t, 0, false)).toBe(0)
    liftToward(t, 1, 1000, false)
    const path = [0, 0.25, 0.5, 0.75, 1].map((k) => liftAt(t, 1000 + k * LIFT_MS, false))
    expect(path[0]).toBe(0)
    expect(Math.max(...path.slice(1, 4))).toBeGreaterThan(1)
    expect(path[4]).toBeCloseTo(1, 9)
    expect(liftMoving(t, 1000 + LIFT_MS - 1)).toBe(true)
    expect(liftMoving(t, 1000 + LIFT_MS)).toBe(false)
    liftToward(t, 1, 5000, false)
    expect(t.at).toBe(1000)
    liftToward(t, 0, 5000, false)
    expect(DROP_MS).toBe(CANCEL_MS)
    expect(liftAt(t, 5000, false)).toBeCloseTo(1, 9)
    expect(liftAt(t, 5000 + DROP_MS / 2, false)).toBeLessThan(0.5)
    expect(liftAt(t, 5000 + DROP_MS, false)).toBe(0)
  })

  it('let go half way up: back down from there, with no jump', () => {
    const t = newLift()
    liftToward(t, 1, 0, false)
    const mid = liftAt(t, LIFT_MS / 4, false)
    liftToward(t, 0, LIFT_MS / 4, false)
    expect(liftAt(t, LIFT_MS / 4, false)).toBeCloseTo(Math.min(1, mid), 9)
  })

  it('with reduced motion: no overshoot', () => {
    const t = newLift()
    liftToward(t, 1, 0, true)
    for (let k = 0; k <= 1; k += 0.05) expect(liftAt(t, k * LIFT_MS, true)).toBeLessThanOrEqual(1)
  })
})
