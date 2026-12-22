/**
 * spriteViewAhead.test.ts - VIEW SPRITE goes to where the sprite will be a moment after the press, so a fast traveller
 * is arriving as the view opens and not leaving (hud/SpriteModal.tsx viewSpriteAt).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const at = vi.hoisted(() => ({ known: (_ms: number): boolean => true }))
vi.mock('../../lib/sprites', async (orig) => ({
  ...(await orig() as object),
  // 18 gibsons on each second, as a class 15.
  spriteDetailNow: (_id: string, _from: unknown, ms: number) => ({ now: at.known(ms) ? { at: { x: BigInt(Math.floor((ms * 18) / 1000)), y: 0n, z: 0n } } : null }),
}))

import { viewSpriteAt } from '../SpriteModal'

const SHOWN = { x: 5n, y: 0n, z: 0n }
afterEach(() => { at.known = () => true })

describe('VIEW SPRITE', () => {
  it('goes one to two seconds ahead of the press', () => {
    const lead = Number(viewSpriteAt('x', SHOWN, 100_000).x) - 1800
    expect(lead).toBeGreaterThanOrEqual(18)
    expect(lead).toBeLessThanOrEqual(36)
  })

  it('to where it is now when that is not known, and to the card\'s own place when neither is', () => {
    at.known = (ms) => ms <= 100_000
    expect(viewSpriteAt('x', SHOWN, 100_000).x).toBe(1800n)
    at.known = () => false
    expect(viewSpriteAt('x', SHOWN, 100_000)).toBe(SHOWN)
  })
})
