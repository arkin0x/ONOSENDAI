/**
 * tubeCam.test.ts - the chase camera kept on the rider's side of the glass (lib/track/tubeCam.ts): inside a glass
 * tube it stays inside, clear of the wall; riding the skin it stays outside, clear of the glass; where the ring is open
 * it is left alone. Plain numbers: nothing drawn, stored or sent.
 */
import { describe, expect, it } from 'vitest'
import { layCourse } from '../course'
import { GT_OUT, GT_R } from '../glassTubes'
import { TUBE_CAM_CLEAR, keepCamInTube } from '../tubeCam'
import type { V3 } from '../surface'

// A straight tube along -z: its floor line at x 0, y 0, its axis GT_R above.
const c = layCourse({ id: 't', name: 't', startS: 0, steps: [{ id: 'GT-ST-256' }, { id: 'GT-CH-128' }] })
const tube = c.placed[0], channel = c.placed[1]
const fromAxis = (p: V3): number => Math.hypot(p[0], p[1] - GT_R)

describe('keepCamInTube', () => {
  it('pulls a camera that would be through the wall back inside, for a rider on the floor', () => {
    const cam: V3 = [0, 45, -100]
    expect(keepCamInTube(tube, 120, 'top', cam)).toBe(true)
    expect(fromAxis(cam)).toBeCloseTo(GT_R - TUBE_CAM_CLEAR, 6)
    expect(cam[2]).toBeCloseTo(-100, 6)
  })
  it('leaves a camera already inside alone', () => {
    const cam: V3 = [0, 8, -100]
    expect(keepCamInTube(tube, 120, 'top', cam)).toBe(false)
    expect(cam).toEqual([0, 8, -100])
  })
  it('pushes a camera inside the glass out past the skin, for a rider on the skin', () => {
    const cam: V3 = [0, 30, -100]
    expect(keepCamInTube(tube, 120, 'under', cam)).toBe(true)
    expect(fromAxis(cam)).toBeCloseTo(GT_OUT + TUBE_CAM_CLEAR, 6)
    expect(cam[1]).toBeGreaterThan(GT_R)
  })
  it('leaves a camera already outside alone', () => {
    const cam: V3 = [0, 60, -100]
    expect(keepCamInTube(tube, 120, 'under', cam)).toBe(false)
  })
  it('leaves an open channel alone, and a lip', () => {
    const cam: V3 = [0, 60, -300]
    expect(keepCamInTube(channel, 40, 'top', cam)).toBe(false)
    expect(keepCamInTube(tube, 120, 'capL', [0, 60, -100])).toBe(false)
  })
})
