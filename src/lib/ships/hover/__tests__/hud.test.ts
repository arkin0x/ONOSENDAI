/**
 * APSIS's THE ORBIT and NOCTURNE's THE STAVE on the screen from the seat: the speed as a number, one smooth gauge, no
 * pips; well-formed and never a NaN, on a phone and a wide screen.
 */
import { describe, expect, it } from 'vitest'
import { apsisSvg } from '../../apsis/hud'
import { nocturneSvg } from '../../nocturne/hud'

const screens = [{ w: 412, h: 915 }, { w: 1440, h: 900 }]

describe.each([['APSIS', apsisSvg], ['NOCTURNE', nocturneSvg]] as const)('%s display', (_name, svg) => {
  it('shows the speed as a number and G/S', () => {
    for (const s of screens) {
      const out = svg({ ...s, speed: 187, top: 256 })
      expect(out).toContain('187')
      expect(out).toContain('G/S')
    }
  })
  it('is well formed (no repeated attribute) and never NaN, whatever comes in', () => {
    for (const s of screens) for (const speed of [0, 128, 256, 400, NaN, -5]) {
      const out = svg({ ...s, speed, top: speed === 128 ? NaN : 256, clearBottom: 0.2 })
      expect(out).not.toMatch(/NaN|Infinity/)
      for (const tag of out.match(/<[a-z]+ [^>]*>/g) ?? []) {
        const names = [...tag.matchAll(/ ([a-z-]+)="/g)].map((m) => m[1])
        expect(new Set(names).size).toBe(names.length)
      }
    }
  })
  it('keeps the middle of the view clear', () => {
    for (const s of screens) {
      const out = svg({ ...s, speed: 200, top: 256 })
      const ys = [...out.matchAll(/ (?:y|cy|y1|y2)="([\d.]+)"/g)].map((m) => Number(m[1]))
      // Under the horizon: on a phone over LOOK (from about 62% down, as UNDERTOW's number), on a wide screen low.
      for (const y of ys) expect(y).toBeGreaterThan(s.h * (s.w < s.h ? 0.5 : 0.6))
      if (s.w < s.h) for (const y of ys) expect(y).toBeLessThan(s.h * 0.62)
    }
  })
})
