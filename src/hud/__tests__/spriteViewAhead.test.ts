/**
 * spriteViewAhead.test.ts - VIEW SPRITE goes to where the sprite will be one step of the following after the press
 * (hud/SpriteModal.tsx viewSpriteAt), and the following keeps the view on it from there (store/spriteFollow.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const at = vi.hoisted(() => ({ known: (_ms: number): boolean => true }))
vi.mock('../../lib/sprites', async (orig) => ({
  ...(await orig() as object),
  // 18 gibsons on each second, as a class 15.
  spriteDetailNow: (_id: string, _from: unknown, ms: number) => ({ now: at.known(ms) ? { at: { x: BigInt(Math.floor((ms * 18) / 1000)), y: 0n, z: 0n } } : null }),
}))

import { viewSpriteAt } from '../SpriteModal'
import { FOLLOW_STEP_MS } from '../../store/spriteFollow'

const SHOWN = { x: 5n, y: 0n, z: 0n }
afterEach(() => { at.known = () => true })

describe('VIEW SPRITE', () => {
  it('goes one step of the following ahead of the press, not seconds', () => {
    const lead = Number(viewSpriteAt('x', SHOWN, 100_000).x) - 1800
    expect(lead).toBe(Math.floor((FOLLOW_STEP_MS * 18) / 1000))
  })

  it('to where it is now when that is not known, and to the card\'s own place when neither is', () => {
    at.known = (ms) => ms <= 100_000
    expect(viewSpriteAt('x', SHOWN, 100_000).x).toBe(1800n)
    at.known = () => false
    expect(viewSpriteAt('x', SHOWN, 100_000)).toBe(SHOWN)
  })
})
