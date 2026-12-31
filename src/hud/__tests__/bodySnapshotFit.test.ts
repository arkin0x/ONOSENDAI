/** The CODEX still is fitted to what lit: every kind fills its tile alike, centred, nothing cut by the edge. */
import { describe, expect, it } from 'vitest'
import { SNAPSHOT_FILL, snapshotFit } from '../bodySnapshot'

const SIDE = 116
function picture(lit: (x: number, y: number) => number): Uint8Array {
  const px = new Uint8Array(SIDE * SIDE * 4)
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) { const v = lit(x, y); const o = (y * SIDE + x) * 4; px[o] = px[o + 1] = px[o + 2] = v; px[o + 3] = 255 }
  return px
}

describe('the CODEX still is fitted to its body', () => {
  it('a small body off to one side is grown and brought to the middle', () => {
    // A 50 px body whose middle is at (75, 65).
    const fit = snapshotFit(picture((x, y) => (Math.abs(x - 75) < 25 && Math.abs(y - 65) < 25 ? 200 : 0)), SIDE)!
    expect(fit.k).toBeCloseTo((SNAPSHOT_FILL * SIDE) / 50, 1)
    expect(fit.cx).toBeCloseTo(75.5 - SIDE / 2, 1)
    expect(fit.cy).toBeCloseTo(65.5 - SIDE / 2, 1)
  })

  it('a body cut by the edge is made smaller, never larger', () => {
    // Tentacles running off the bottom (row 0 of the pixels read).
    const fit = snapshotFit(picture((x, y) => (Math.abs(x - 58) < 14 && y < 90 ? 200 : 0)), SIDE)!
    expect(fit.k).toBeLessThanOrEqual(0.8)
  })

  it('a faint halo is not counted as the body, and an empty picture asks for nothing', () => {
    const fit = snapshotFit(picture((x, y) => (Math.abs(x - 58) < 25 && Math.abs(y - 58) < 25 ? 220 : 20)), SIDE)!
    expect(fit.k).toBeCloseTo((SNAPSHOT_FILL * SIDE) / 50, 1)
    expect(snapshotFit(picture(() => 10), SIDE)).toBeNull()
  })
})
