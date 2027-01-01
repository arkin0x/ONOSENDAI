/**
 * UNDERTOW's airbrake tells on the seat's screen (hud.ts airbrakeChevrons): a small chevron each side of the number,
 * faint when in, amber by how far out, inside the span the controls keep clear of.
 */
import { describe, expect, it } from 'vitest'
import { airbrakeChevrons, speedSpan, speedSvg } from '../hud'

const xs = (svg: string): number[] => [...svg.matchAll(/points="([^"]+)"/g)].flatMap((m) => m[1].split(' ').map((p) => Number(p.split(',')[0])))

describe('the airbrakes\' chevrons by the seat\'s speed', () => {
  it('both in: two faint outlines, no amber', () => {
    const s = airbrakeChevrons(200, 700, 40, 0, 0)
    expect(s.match(/<polygon/g)?.length).toBe(2)
    expect(s).not.toContain('255,176,0')
  })
  it('one out lights only its own side, by how far it is out; fully out it glows', () => {
    const half = airbrakeChevrons(200, 700, 40, 0.5, 0)
    const [left, right] = half.split('<polygon').slice(1)
    expect(left).toContain('rgba(255,176,0,0.68)')
    expect(right).not.toContain('255,176,0')
    const full = airbrakeChevrons(200, 700, 40, 0, 1)
    expect(full.split('<polygon')[2]).toContain('drop-shadow')
  })
  it('drawn with the number at phone and desk sizes, inside the span the controls keep clear of', () => {
    for (const [w, h] of [[412, 915], [390, 844], [1440, 900]]) {
      const svg = speedSvg({ w, h, speed: 200, top: 256, airL: 1, airR: 0.3 })
      const [l, r] = speedSpan(w, h)
      const x = xs(svg)
      expect(x.length).toBe(12)
      expect(Math.min(...x)).toBeGreaterThanOrEqual(l - 0.5)
      expect(Math.max(...x)).toBeLessThanOrEqual(r + 0.5)
    }
  })
  it('no numbers given: both in, nothing broken', () => {
    expect(airbrakeChevrons(200, 700, 40, Number.NaN, undefined)).not.toContain('NaN')
  })
})
