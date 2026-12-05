/**
 * hintRoom.test.ts - the room for the first visit's step box on a short screen (terrain/hintRoom.ts), and a scene
 * label giving way where it meets the HUD (lib/labelClear.ts).
 */

import { describe, expect, it } from 'vitest'
import { HINT_AIR, hintRoom } from '../hintRoom'
import { LABEL_HUD_AIR, easeShare, meetsHud } from '../../lib/labelClear'

describe('the step box\'s room on a short screen', () => {
  it('runs from past the stack to short of the nearest of the right column, level with the stack\'s top', () => {
    const stack = { left: 8, top: 12, right: 205, bottom: 90 }
    const compass = { left: 445, top: 12, right: 556, bottom: 124 }
    const tools = { left: 362, top: 63, right: 424, bottom: 230 }
    expect(hintRoom({ width: 568 }, stack, [compass, tools])).toEqual({ left: 205 + HINT_AIR, right: 362 - HINT_AIR, top: 12 })
  })

  it('with no stack and no column, the screen\'s 16px gutters at 12px from the top', () => {
    expect(hintRoom({ width: 640 }, null, [])).toEqual({ left: 16, right: 624, top: 12 })
  })

  it('never inside out: a stack reaching the column leaves no width rather than a negative one', () => {
    const r = hintRoom({ width: 400 }, { left: 8, top: 12, right: 380, bottom: 60 }, [{ left: 300, top: 12, right: 392, bottom: 100 }])
    expect(r.right).toBe(r.left)
  })
})

describe('a scene label against the HUD', () => {
  const hud = [{ box: { left: 100, top: 100, right: 200, bottom: 140 } }]
  it('meets a box it overlaps or comes within the air of, and not one farther off', () => {
    expect(meetsHud({ left: 150, top: 120, right: 260, bottom: 132 }, hud)).toBe(true)
    expect(meetsHud({ left: 200 + LABEL_HUD_AIR - 1, top: 120, right: 260, bottom: 132 }, hud)).toBe(true)
    expect(meetsHud({ left: 200 + LABEL_HUD_AIR + 1, top: 120, right: 260, bottom: 132 }, hud)).toBe(false)
    expect(meetsHud({ left: 150, top: 150, right: 260, bottom: 162 }, hud)).toBe(false)
    expect(meetsHud({ left: 0, top: 0, right: 10, bottom: 10 }, [])).toBe(false)
  })

  it('fades out and back in over a fraction of a second, and settles exactly', () => {
    let share = 1
    for (let i = 0; i < 3; i++) share = easeShare(share, 0, 1 / 60)
    expect(share).toBeGreaterThan(0)
    expect(share).toBeLessThan(1)
    for (let i = 0; i < 60; i++) share = easeShare(share, 0, 1 / 60)
    expect(share).toBe(0)
    for (let i = 0; i < 60; i++) share = easeShare(share, 1, 1 / 60)
    expect(share).toBe(1)
  })
})
