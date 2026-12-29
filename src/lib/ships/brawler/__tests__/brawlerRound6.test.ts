/**
 * brawlerRound6.test.ts - the Brawler's dash HUD on a phone held upright (owner, 2026-12-28, a phone screenshot: WEAPON
 * and JUMP covered the heading): the HUD keeps its place on the phones we draw (360x800, 390x844, 412x915), and on a
 * shorter screen it rises just enough that its foot stays SEAT_CONTROLS_PX over the bottom, over JUMP, DOWN and WEAPON.
 * The controls' own drop is CSS (styles.css --seat-drop).
 */
import { describe, expect, it } from 'vitest'
import { brawlerHudLayout, dashEdgeTan, HOTBAR_PX, SEAT_CONTROLS_PX, THROTTLE_PX } from '../hud'
import { SEAT_UPRIGHT, SEAT_WIDE } from '../model'

/** The view's half height's tangent at a size (scene/PortraitFovLens: upright 100 degrees across, at most 120 tall; wide 55 tall). */
const tanOf = (w: number, h: number): number => {
  if (w >= h) return Math.tan((55 * Math.PI) / 360)
  const across = Math.tan((100 * Math.PI) / 360)
  return Math.min(Math.tan((120 * Math.PI) / 360), (across * h) / w)
}
/** The plate's foot and top, CSS px over the screen's bottom, its left and right edges, CSS px (its y and h in half heights from the middle). */
const box = (w: number, h: number) => {
  const p = brawlerHudLayout(w / h, w, tanOf(w, h))
  const half = (p.h * h) / 2
  const mid = ((1 + p.x) / 2) * w
  return { foot: (h / 2) * (1 + p.y - p.h / 2), top: (h / 2) * (1 + p.y + p.h / 2), left: mid - (p.ratio * half) / 2, right: mid + (p.ratio * half) / 2, mid }
}
const SIZES = [[360, 780], [390, 844], [412, 915], [1500, 1560], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]] as const

describe('the Brawler dash HUD (round 9: "in that dead black space above the hotbar ... check at every screen size")', () => {
  it('sits over the hotbar, or over the seat buttons where it reaches them, at every size', () => {
    for (const [w, h] of SIZES) expect(box(w, h).foot).toBeGreaterThanOrEqual(Math.min(SEAT_CONTROLS_PX, HOTBAR_PX) - 0.01)
    for (const [w, h] of [[360, 780], [390, 844], [412, 915]] as const) expect(box(w, h).foot).toBeGreaterThanOrEqual(SEAT_CONTROLS_PX - 0.01)
  })
  it('stands on the dark dash, under its edge as the seat sees it, wherever there is room', () => {
    for (const [w, h] of SIZES) {
      const upright = w < h
      const edge = (h / 2) * (1 + dashEdgeTan((upright ? SEAT_UPRIGHT.dip : SEAT_WIDE.dip) ?? 0) / tanOf(w, h))
      const b = box(w, h)
      // Where the dark is tall enough for it, its top is under the edge; else it is at least near it.
      expect(b.top).toBeLessThanOrEqual(edge + 0.3 * (b.top - b.foot) + 0.01)
    }
  })
  it('stands in the middle on the owner\'s tablet and on wide screens, never over the throttle on a phone', () => {
    for (const [w, h] of [[1500, 1560], [768, 1024], [1440, 900], [1920, 1080], [1024, 768]] as const) expect(Math.abs(box(w, h).mid - w / 2)).toBeLessThan(0.5)
    for (const [w, h] of [[360, 780], [390, 844], [412, 915]] as const) expect(box(w, h).left).toBeGreaterThanOrEqual(Math.min(w * 0.33, THROTTLE_PX) - 0.5)
  })
})
