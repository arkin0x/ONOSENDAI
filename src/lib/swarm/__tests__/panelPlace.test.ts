/**
 * panelPlace.test.ts - the held launch panel's place (owner, 2026-12-17: "the control panel for the swarm pod was
 * hidden on desktop too"): over the hotbar's right end when that is clear, elsewhere when it is not, always whole on
 * the screen, clear of every control and the cross, never under PANEL_MIN. scripts/swarm-panel-layout.mjs checks the
 * real app's boxes at every common size.
 */

import { describe, expect, it } from 'vitest'
import { COVER_RISE, HELD_INSET, HELD_SHARE, PANEL_GAP, PANEL_MAX, PANEL_MIN, boxesMeet, heldSpot, placeHeld, placePanel, room, type Box } from '../panelPlace'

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
