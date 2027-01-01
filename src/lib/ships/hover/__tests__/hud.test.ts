/**
 * APSIS's THE ORBIT and NOCTURNE's THE RAIL on the screen from the seat: the speed as a number, one smooth gauge, no
 * pips; well-formed and never a NaN, on a phone and a wide screen. NOCTURNE's airbrake blades light with the panels.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { apsisSvg } from '../../apsis/hud'
import { nocturneSvg } from '../../nocturne/hud'
import { undertowLive } from '../../undertow/state'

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

describe('NOCTURNE display, THE RAIL', () => {
  afterEach(() => { undertowLive.brakeL = 0; undertowLive.brakeR = 0 })
  const blade = (out: string, side: 'l' | 'r'): string => out.match(new RegExp(`<polygon class="nc-brake-${side}"[^>]*>`))?.[0] ?? ''

  it('has no music staff and no note left (owner, 2027-01-01: "the music note HUD on the Nocturne is silly")', () => {
    for (const s of screens) for (const speed of [0, 128, 256]) {
      const out = nocturneSvg({ ...s, speed, top: 256 })
      expect(out).not.toMatch(/<ellipse|rotate\(/)
      // One line only, the fill's bright edge: no five staff lines, no note stem.
      expect(out.match(/<line /g) ?? []).toHaveLength(1)
    }
  })

  it('lights each airbrake blade as its panel opens, amber fully out, outline only folded', () => {
    for (const s of screens) {
      const folded = nocturneSvg({ ...s, speed: 128, top: 256, brakeL: 0, brakeR: 0 })
      expect(blade(folded, 'l')).toContain('fill-opacity="0"')
      expect(blade(folded, 'r')).toContain('fill-opacity="0"')
      const half = nocturneSvg({ ...s, speed: 128, top: 256, brakeL: 0.5, brakeR: 0 })
      expect(blade(half, 'l')).toMatch(/fill="#e6ebf2" fill-opacity="0\.5[0-9]"/)
      expect(blade(half, 'r')).toContain('fill-opacity="0"')
      const full = nocturneSvg({ ...s, speed: 128, top: 256, brakeL: 0, brakeR: 1 })
      expect(blade(full, 'r')).toContain('fill="#ffb000"')
      expect(blade(full, 'l')).not.toContain('#ffb000')
    }
  })

  it('reads the ride\'s airbrakes when none are given', () => {
    undertowLive.brakeL = 1
    undertowLive.brakeR = 0.4
    const out = nocturneSvg({ w: 412, h: 915, speed: 90, top: 256 })
    expect(blade(out, 'l')).toContain('fill="#ffb000"')
    expect(blade(out, 'r')).toMatch(/fill="#e6ebf2" fill-opacity="0\.4[0-9]"/)
  })

  it('fills the rail with the speed and nothing moves as the number changes', () => {
    for (const s of screens) {
      const fill = (speed: number): number => Number(nocturneSvg({ ...s, speed, top: 256 }).match(/<rect [^>]*width="([\d.]+)"/)?.[1] ?? 0)
      expect(nocturneSvg({ ...s, speed: 0, top: 256 })).not.toContain('<rect ')
      expect(fill(64)).toBeGreaterThan(0)
      expect(fill(192)).toBeCloseTo(fill(64) * 3, 0)
      // The number, G/S, the rail and the blades stand still from 5 G/S to 187 G/S.
      const still = (out: string): string => out.replace(/<rect [^>]*>|<line [^>]*>|<linearGradient[^>]*>|<tspan[^>]*>[^<]*<\/tspan>/g, '')
      expect(still(nocturneSvg({ ...s, speed: 5, top: 256 }))).toBe(still(nocturneSvg({ ...s, speed: 187, top: 256 })))
    }
  })

  it('keeps clear of the pads at the right on a wide screen and inside a phone\'s width', () => {
    for (const s of screens) {
      const out = nocturneSvg({ ...s, speed: 256, top: 256, brakeL: 1, brakeR: 1 })
      const xs = [...out.matchAll(/ (?:x|x1|x2)="([\d.]+)"/g), ...out.matchAll(/(?:points="| )([\d.]+),/g)].map((m) => Number(m[1]))
      for (const x of xs) {
        expect(x).toBeGreaterThan(s.w < s.h ? 8 : s.w * 0.3)
        // A wide screen's DRIVE and LOOK stand within about 240 px of the right edge.
        expect(x).toBeLessThan(s.w < s.h ? s.w - 8 : s.w - 300)
      }
    }
  })
})

describe('each racer keeps its own airbrake indicator (UNDERTOW\'s chevrons are its own)', () => {
  afterEach(() => { undertowLive.brakeL = 0; undertowLive.brakeR = 0 })
  it('APSIS\'s display draws no chevrons (its airbrakes show on its dash); NOCTURNE\'s blades read the shares the screen passes', () => {
    for (const s of screens) {
      expect(apsisSvg({ ...s, speed: 200, top: 256, airL: 1, airR: 1 } as Parameters<typeof apsisSvg>[0])).not.toContain('<polygon')
      undertowLive.brakeL = 0; undertowLive.brakeR = 0
      const shut = nocturneSvg({ ...s, speed: 200, top: 256, airL: 0, airR: 0 })
      const out = nocturneSvg({ ...s, speed: 200, top: 256, airL: 1, airR: 0 })
      expect(shut).not.toContain('#ffb000')
      expect(out).toContain('#ffb000')
    }
  })
})

