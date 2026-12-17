/**
 * panelPlace.test.ts - the held launch panel's place (owner, 2026-12-17: "the control panel for the swarm pod was
 * hidden on desktop too"): over the hotbar's right end when that is clear, elsewhere when it is not, always whole on
 * the screen, clear of every control and the cross, never under PANEL_MIN. scripts/swarm-panel-layout.mjs checks the
 * real app's boxes at every common size.
 */

import { describe, expect, it } from 'vitest'
import { COVER_RISE, HELD_INSET, HELD_SHARE, PANEL_GAP, PANEL_MAX, PANEL_MIN, TOUCH_MIN, boxesMeet, drawnOf, heldSpot, placeCorner, placeHeld, placePanel, room, type Box } from '../panelPlace'

const box = (left: number, top: number, w: number, h: number): Box => ({ left, top, right: left + w, bottom: top + h })
const onScreen = (b: Box, w: number, h: number): boolean => { const r = room(b); return r.left >= 0 && r.top >= 0 && r.right <= w && r.bottom <= h }

describe('the launch panel\'s place', () => {
  it('a desktop with nothing over the hotbar: right over its right end, sized from the screen', () => {
    const hotbar = box(488, 785, 462, 100)
    const b = placePanel(1440, 900, hotbar, [hotbar])
    expect(b.right).toBe(hotbar.right)
    expect(b.bottom).toBe(hotbar.top - PANEL_GAP)
    expect(b.right - b.left).toBe(Math.min(PANEL_MAX, Math.round(0.2 * 900)))
    expect(onScreen(b, 1440, 900)).toBe(true)
  })

  it('a control over the hotbar\'s right end: the panel climbs over it or moves aside, never onto it', () => {
    const hotbar = box(440, 620, 400, 90)
    const tools = box(700, 430, 150, 180)
    const b = placePanel(1280, 720, hotbar, [hotbar, tools])
    expect(boxesMeet(room(b), tools)).toBe(false)
    expect(boxesMeet(room(b), hotbar)).toBe(false)
    expect(onScreen(b, 1280, 720)).toBe(true)
  })

  it('a short window: smaller, never under PANEL_MIN, still whole and clear of the cross', () => {
    const hotbar = box(440, 500, 400, 90)
    const b = placePanel(1280, 600, hotbar, [hotbar])
    const side = b.right - b.left
    expect(side).toBeGreaterThanOrEqual(PANEL_MIN)
    expect(onScreen(b, 1280, 600)).toBe(true)
    expect(boxesMeet(room(b), box(640 - 56, 300 - 56, 112, 112))).toBe(false)
  })

  it('the open cover\'s rise is kept clear too', () => {
    const hotbar = box(400, 700, 400, 100)
    const over = box(600, 380, 300, 40)
    const b = placePanel(1440, 900, hotbar, [hotbar, over])
    const side = b.right - b.left
    expect(b.top - side * COVER_RISE - PANEL_GAP).toBeGreaterThanOrEqual(0)
    expect(boxesMeet(room(b), over)).toBe(false)
  })
})

describe('with a finger: held where the Compiler is (owner, 2026-12-17, his foldable)', () => {
  const mid = (b: Box): [number, number] => [(b.left + b.right) / 2, (b.top + b.bottom) / 2]
  it('low on the right at every touch size, near the hammer\'s pivot, never up the screen', () => {
    for (const [w, h] of [[884, 925], [925, 884], [768, 1024], [1024, 768], [412, 915], [390, 844], [844, 390], [932, 430]]) {
      const b = placeHeld(w, h)
      const [x, y] = mid(b)
      const [px, py] = heldSpot(w, h)
      expect(Math.hypot(x - px, y - py)).toBeLessThan(0.06 * (h + 2 * HELD_INSET))
      expect(x).toBeGreaterThan(w / 2)
      expect(y).toBeGreaterThan(0.7 * h)
    }
  })
  it('at the hammer\'s scale: a share of the height, never under PANEL_MIN nor over PANEL_MAX', () => {
    expect(placeHeld(884, 925).right - placeHeld(884, 925).left).toBe(Math.round(HELD_SHARE * (925 + 2 * HELD_INSET)))
    expect(placeHeld(844, 390).right - placeHeld(844, 390).left).toBe(PANEL_MIN)
    expect(placeHeld(1366, 2048).right - placeHeld(1366, 2048).left).toBe(PANEL_MAX)
  })
})

describe('with a finger: the remote in the bottom right corner, below JUMP and DOWN (owner, 2026-12-17)', () => {
  // The controls as the app draws them (scripts/swarm-panel-layout.mjs measured them): the action column, JUMP, DOWN,
  // the hotbar's slots and GO.
  const phone = { w: 390, h: 844, controls: [box(188, 587, 58, 150), box(254, 584, 64, 64), box(324, 612, 52, 52), box(6, 745, 377, 44), box(301, 794, 82, 44)], below: 648 }
  const fold = { w: 884, h: 925, controls: [box(674, 668, 66, 150), box(748, 709, 64, 64), box(818, 737, 52, 52), box(245, 826, 394, 44), box(553, 875, 86, 44)], below: 773 }
  const flat = { w: 844, h: 390, controls: [box(634, 133, 66, 150), box(708, 174, 64, 64), box(778, 202, 52, 52), box(225, 291, 394, 44), box(533, 340, 86, 44)], below: 238 }
  for (const [name, at] of Object.entries({ phone, fold, flat })) {
    it(`${name}: what is drawn, its lid open, is whole on the screen, under no control, below JUMP, at least TOUCH_MIN`, () => {
      const b = placeCorner(at.w, at.h, at.controls, at.below, placeHeld(at.w, at.h).right - placeHeld(at.w, at.h).left)!
      expect(b).not.toBeNull()
      const d = drawnOf(b)
      expect(b.right - b.left).toBeGreaterThanOrEqual(TOUCH_MIN)
      expect(d.left).toBeGreaterThanOrEqual(0)
      expect(d.right).toBeLessThanOrEqual(at.w)
      expect(d.bottom).toBeLessThanOrEqual(at.h)
      expect(d.top).toBeGreaterThanOrEqual(at.below)
      for (const c of at.controls) expect(boxesMeet(d, c)).toBe(false)
      expect((d.left + d.right) / 2).toBeGreaterThan(at.w / 2)
    })
  }
  it('no room below JUMP: the lowest clear place right of the middle, never under a control', () => {
    const controls = [...phone.controls, box(0, 650, 390, 200)]
    const b = placeCorner(390, 844, controls, 648, 166)!
    const d = drawnOf(b)
    for (const c of controls) expect(boxesMeet(d, c)).toBe(false)
    expect(d.bottom).toBeLessThanOrEqual(650)
  })
})
