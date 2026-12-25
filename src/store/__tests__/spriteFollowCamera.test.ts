/**
 * spriteFollowCamera.test.ts - the camera keeps a followed sprite in the middle of the screen (owner, 2026-12-25: "the
 * fast sprites immediately run away from your view ... I'd like it to follow them"). A sprite going 50 cells a second,
 * the cursor set where it will be every FOLLOW_STEP_MS (store/spriteFollow.ts), the camera easing after the cursor
 * at 60 frames a second as Scene.tsx does with lib/cameraFollow.ts followTau: the camera's middle stays within a cell of
 * the sprite. Without the follow's crisp ease and lead, the middle trailed it by about ten cells, a third of a desktop
 * screen.
 */
import { describe, expect, it } from 'vitest'
import { FAR_CELLS, FAR_FOLLOW_TAU, FOLLOW_TAU, followTau } from '../../lib/cameraFollow'
import { FOLLOW_LEAD_MS, FOLLOW_STEP_MS } from '../spriteFollow'

/** How far behind the sprite the camera's middle is after `seconds`, in cells, at `speed` cells a second. */
function lagAfter(seconds: number, speed: number, tracking: boolean, leadMs: number): number {
  const dt = 1 / 60
  let cam = 0
  let cursor = 0
  let nextStep = 0
  let t = 0
  for (; t < seconds; t += dt) {
    if (t >= nextStep) { cursor = speed * (t + leadMs / 1000); nextStep += FOLLOW_STEP_MS / 1000 }
    const tau = followTau(Math.abs(cursor - cam), tracking)
    cam += (cursor - cam) * (1 - Math.exp(-dt / tau))
  }
  return Math.abs(speed * t - cam)
}

describe('the camera keeps up with a followed sprite', () => {
  it('a sprite going 50 cells a second stays within a cell of the middle', () => {
    for (const s of [0.5, 1, 2, 4]) expect(lagAfter(s, 50, true, FOLLOW_LEAD_MS)).toBeLessThan(1)
  })

  it('without it the middle fell about ten cells behind', () => {
    expect(lagAfter(1, 50, false, FOLLOW_STEP_MS)).toBeGreaterThan(8)
  })

  it('following a sprite, the ease is crisp short of a far jump, and a far jump still glides', () => {
    expect(followTau(20, true)).toBe(FOLLOW_TAU)
    expect(followTau(20, false)).toBeGreaterThan(FOLLOW_TAU)
    expect(followTau(FAR_CELLS * 2, true)).toBe(FAR_FOLLOW_TAU)
    expect(followTau(2, false)).toBe(FOLLOW_TAU)
  })

  it('the lead is the crisp ease plus half a step', () => {
    expect(FOLLOW_LEAD_MS).toBe(FOLLOW_TAU * 1000 + FOLLOW_STEP_MS / 2)
  })
})
