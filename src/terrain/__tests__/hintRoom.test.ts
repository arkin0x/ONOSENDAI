/**
 * hintRoom.test.ts - the room for the first visit's step box on a short screen (terrain/hintRoom.ts), and a scene
 * label giving way where it meets the HUD (lib/labelClear.ts).
 */

import { describe, expect, it } from 'vitest'
import { CHAIN_RESERVE, CHIP_RESERVE, HINT_AIR, ROW_AIR, rowRoom, stackReserve, topRoom } from '../hintRoom'
import { LABEL_HUD_AIR, LABEL_HUD_BACK_AIR, easeShare, farFromHud, meetsHud } from '../../lib/labelClear'

describe('the stack\'s reserve: the widest the status row gets', () => {
  it('counts CHAIN and both count chips whatever shows now, so a chip coming or going never moves the box', () => {
    // CHAIN 140 wide from 12, 6px between chips: 12 + 150 (CHAIN's least) + 2 * (6 + CHIP_RESERVE).
    expect(stackReserve(12, 140, 6, 155)).toBe(12 + CHAIN_RESERVE + 2 * (6 + CHIP_RESERVE))
    // A wider CHAIN counts at its own width.
    expect(stackReserve(12, 200, 6, 155)).toBe(12 + 200 + 2 * (6 + CHIP_RESERVE))
  })

  it('never narrows at one width: the reserve already made stands', () => {
    expect(stackReserve(12, 140, 6, 155, 400)).toBe(400)
  })

  it('takes what the stack draws under the row when that reaches farther (a long notice)', () => {
    expect(stackReserve(12, 140, 6, 360)).toBe(360)
  })

  it('no wider than the row may be, past which its chips wrap under CHAIN', () => {
    expect(stackReserve(12, 140, 6, 155, 0, 180)).toBe(12 + 180)
  })

  it('with no status row, only what the stack draws', () => {
    expect(stackReserve(null, 0, 6, 155)).toBe(155)
  })
})

describe('the top room', () => {
  it('runs from past the reserve to short of the nearest of the right column', () => {
    const compass = { left: 445, top: 12, right: 556, bottom: 124 }
    const tools = { left: 520, top: 63, right: 600, bottom: 230 }
    expect(topRoom({ width: 667 }, 290, 12, [compass, tools])).toEqual({ left: 290 + HINT_AIR, right: 445 - HINT_AIR, top: 12 })
  })

  it('with no column, to the screen\'s 16px gutter', () => {
    expect(topRoom({ width: 640 }, 0, 12, [])).toEqual({ left: 16, right: 624, top: 12 })
  })

  it('never inside out: a reserve past the column leaves no width rather than a negative one', () => {
    const r = topRoom({ width: 400 }, 380, 12, [{ left: 300, top: 12, right: 392, bottom: 100 }])
    expect(r.right).toBe(r.left)
  })
})

describe('the bottom row\'s free columns', () => {
  it('are the two columns held for HOP HERE, a few pixels in from the cells either side', () => {
    expect(rowRoom({ left: 220, right: 306, top: 270, bottom: 314 })).toEqual({ left: 220 + ROW_AIR, right: 306 - ROW_AIR, top: 270, bottom: 314 })
  })
})

describe('a scene label against the HUD', () => {
  const hud = [{ box: { left: 100, top: 100, right: 200, bottom: 140 }, folds: false }]
  it('meets a box it overlaps or comes within the air of, and not one farther off', () => {
    expect(meetsHud({ left: 150, top: 120, right: 260, bottom: 132 }, hud)).toBe(true)
    expect(meetsHud({ left: 200 + LABEL_HUD_AIR - 1, top: 120, right: 260, bottom: 132 }, hud)).toBe(true)
    expect(meetsHud({ left: 200 + LABEL_HUD_AIR + 1, top: 120, right: 260, bottom: 132 }, hud)).toBe(false)
    expect(meetsHud({ left: 150, top: 150, right: 260, bottom: 162 }, hud)).toBe(false)
    expect(meetsHud({ left: 0, top: 0, right: 10, bottom: 10 }, [])).toBe(false)
  })

  it('needs more air to come back than it took to give way, so a label on the edge does not pulse', () => {
    const label = { left: 200 + LABEL_HUD_AIR + 4, top: 120, right: 260, bottom: 132 }
    expect(meetsHud(label, hud)).toBe(false)
    expect(meetsHud(label, hud, LABEL_HUD_BACK_AIR)).toBe(true)
  })

  it('never meets HUD folded away (the walk pad\'s last unfolded box), only one that stands', () => {
    const label = { left: 20, top: 250, right: 120, bottom: 262 }
    const padBox = { left: 0, top: 200, right: 180, bottom: 320 }
    expect(meetsHud(label, [{ box: padBox, folds: true }])).toBe(false)
    expect(meetsHud(label, [{ box: padBox, folds: true, live: padBox }])).toBe(true)
  })

  it('is far from the HUD when its anchor is farther than its reach from every box that stands', () => {
    expect(farFromHud(400, 120, 50, hud)).toBe(true)
    expect(farFromHud(240, 120, 50, hud)).toBe(false)
    expect(farFromHud(150, 250, 50, [{ box: { left: 0, top: 200, right: 300, bottom: 320 }, folds: true }])).toBe(true)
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
