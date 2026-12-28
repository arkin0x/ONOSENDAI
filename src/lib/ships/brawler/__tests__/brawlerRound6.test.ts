/**
 * brawlerRound6.test.ts - the Brawler's dash HUD on a phone held upright (owner, 2026-12-28, a phone screenshot: WEAPON
 * and JUMP covered the heading): the HUD keeps its place on the phones we draw (360x800, 390x844, 412x915), and on a
 * shorter screen it rises just enough that its foot stays SEAT_CONTROLS_PX over the bottom, over JUMP, DOWN and WEAPON.
 * The controls' own drop is CSS (styles.css --seat-drop).
 */
import { describe, expect, it } from 'vitest'
import { brawlerHudLayout, SEAT_CONTROLS_PX } from '../hud'
import { GATHER_PX, gatherMarks, type MarkAt, type MarkGroup } from '../targetMarks'

/** The plate's foot, CSS px over the screen's bottom (its y and h in half heights from the middle). */
const footPx = (w: number, h: number): number => {
  const p = brawlerHudLayout(w / h, w)
  return (h / 2) * (1 + p.y - p.h / 2)
}

describe('the Brawler dash HUD on a phone', () => {
  it('keeps its place on the phones we draw', () => {
    for (const [w, h] of [[360, 800], [390, 844], [412, 915]] as const) expect(brawlerHudLayout(w / h, w).y).toBe(-0.28)
  })
  it('stays clear of the seat controls on a short screen', () => {
    for (const [w, h] of [[360, 640], [390, 700], [412, 732], [390, 844]] as const) expect(footPx(w, h)).toBeGreaterThanOrEqual(SEAT_CONTROLS_PX - 0.01)
  })
  it('lies flat on a wide screen as before', () => {
    expect(brawlerHudLayout(1440 / 900, 1440).ratio).toBeGreaterThan(3)
  })
})

describe('the landing marks gathered (owner, 2026-12-28: "you can aggregate the target triangles")', () => {
  const at = (x: number, y: number, since = 0.5, burst = -0.4): MarkAt => ({ x, y, since, burst })
  it('N missiles aimed at nearby points give one mark with count N, at their middle', () => {
    const N = 7
    const marks = Array.from({ length: N }, (_, i) => at(200 + (i % 3) * 4, 300 + Math.floor(i / 3) * 4, 0.1 * (i + 1)))
    const out: MarkGroup[] = []
    expect(gatherMarks(marks, N, out)).toBe(1)
    expect(out[0].count).toBe(N)
    expect(out[0].x).toBeGreaterThan(200); expect(out[0].x).toBeLessThan(208)
    // It locked in with its first missile, never again as more joined.
    expect(out[0].since).toBeCloseTo(0.1 * N)
    expect(out[0].burst).toBe(-1)
  })
  it('marks far apart stay apart', () => {
    const out: MarkGroup[] = []
    expect(gatherMarks([at(10, 10), at(10 + 3 * GATHER_PX, 10)], 2, out)).toBe(2)
    expect(out[0].count + out[1].count).toBe(2)
  })
  it('the count drops as its missiles blow; the last blast grows and fades it', () => {
    const out: MarkGroup[] = []
    gatherMarks([at(50, 50, 1, 0.1), at(52, 50, 1, -0.2), at(50, 53, 1, -0.3)], 3, out)
    expect(out[0].count).toBe(2)
    expect(out[0].burst).toBe(-1)
    gatherMarks([at(50, 50, 1, 0.2), at(52, 50, 1, 0.05), at(50, 53, 1, 0.12)], 3, out)
    expect(out[0].count).toBe(0)
    expect(out[0].burst).toBeCloseTo(0.05)
  })
})
