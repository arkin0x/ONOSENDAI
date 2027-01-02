/**
 * prism.test.ts - TRIARCH's dual PRISM laser as numbers (lib/ships/triarch/prism.ts; the owner's ruling and the
 * design's table): the fans' spread and each ray's damage over the three seconds of a hold, the colours blending to
 * white, the rays meeting at one point at full focus, and the reticle the design drew.
 */
import { describe, expect, it } from 'vitest'
import { PRISM_FOCUS_G, PRISM_FOCUS_S, PRISM_RAYS, PRISM_SPECTRUM, PRISM_STEPS, prismAt, prismColour, prismColourIndex, prismDir, prismPulse, prismYaw } from '../prism'
import { prismReticle, triarchHudSvg } from '../hud'
import { TRIARCH_EYE, TRIARCH_PRISM } from '../look'

describe('the PRISM over a hold', () => {
  it('is the design\'s table at each second: fan, toe, white and damage', () => {
    expect(PRISM_STEPS.map((s) => [s.t, s.fan, s.toe, s.white, s.dmg])).toEqual([[0, 36, 6, 0, 1], [1, 22, 3.5, 0.35, 1.4], [2, 9, 1.2, 0.72, 2], [3, 0, 0, 1, 3]])
    for (const s of PRISM_STEPS) expect(prismAt(s.t)).toMatchObject({ fan: s.fan, toe: s.toe, white: s.white, dmg: s.dmg })
  })

  it('a tap is the wide fan at 1.0 a ray; held 3 s it is one point at 3.0 a ray, 30 into one block', () => {
    expect(PRISM_FOCUS_S).toBe(3)
    expect(PRISM_RAYS).toBe(10)
    expect(prismAt(0)).toMatchObject({ fan: 36, dmg: 1, white: 0, focused: false })
    expect(prismAt(3)).toMatchObject({ fan: 0, toe: 0, dmg: 3, white: 1, focused: true })
    expect(prismPulse(0)).toBe(10)
    expect(prismPulse(3)).toBe(30)
    // Held longer it stays there.
    expect(prismAt(9)).toMatchObject({ fan: 0, dmg: 3, focused: true })
  })

  it('the spread only closes and the damage only rises, straight from one second to the next', () => {
    let fan = Infinity, dmg = 0
    for (let t = 0; t <= 3.0001; t += 0.05) {
      const a = prismAt(t)
      expect(a.fan).toBeLessThanOrEqual(fan + 1e-9)
      expect(a.dmg).toBeGreaterThanOrEqual(dmg - 1e-9)
      fan = a.fan; dmg = a.dmg
    }
    expect(prismAt(0.5).dmg).toBeCloseTo(1.2, 9)
    expect(prismAt(2.5).dmg).toBeCloseTo(2.5, 9)
    expect(prismAt(1.5).fan).toBeCloseTo(15.5, 9)
  })

  it('a bad time is a tap', () => {
    expect(prismAt(Number.NaN)).toMatchObject({ t: 0, dmg: 1 })
    expect(prismAt(-4)).toMatchObject({ t: 0, dmg: 1 })
  })
})

describe('the rays', () => {
  it('each emitter\'s five are the spectrum, violet inboard to red outboard, mirrored', () => {
    // Starboard: its inboard ray is the one turned most to port (i = -2).
    expect([-2, -1, 0, 1, 2].map((i) => prismColourIndex(1, i))).toEqual([0, 1, 2, 3, 4])
    expect([-2, -1, 0, 1, 2].map((i) => prismColourIndex(-1, i))).toEqual([4, 3, 2, 1, 0])
    expect(prismColour(1, -2, 0)).toEqual([...PRISM_SPECTRUM[0]])
    expect(prismColour(1, 2, 0)).toEqual([...PRISM_SPECTRUM[4]])
    expect(prismColour(-1, -2, 0)).toEqual([...PRISM_SPECTRUM[4]])
  })

  it('blend to white as the hold focuses', () => {
    const red = prismColour(1, 2, prismAt(0).white), mid = prismColour(1, 2, prismAt(1.5).white), white = prismColour(1, 2, prismAt(3).white)
    expect(red[1]).toBeCloseTo(0x2b / 255, 9)
    expect(mid[1]).toBeGreaterThan(red[1])
    expect(mid[1]).toBeLessThan(1)
    expect(white).toEqual([1, 1, 1])
    for (const side of [1, -1] as const) for (let i = -2; i <= 2; i++) expect(prismColour(side, i, 1)).toEqual([1, 1, 1])
  })

  it('a tap fans 36 degrees a side, toed 6 out; the two fans mirror each other', () => {
    const a = prismAt(0)
    expect([-2, -1, 0, 1, 2].map((i) => prismYaw(1, i, a))).toEqual([-12, -3, 6, 15, 24])
    expect([-2, -1, 0, 1, 2].map((i) => prismYaw(-1, i, a))).toEqual([-24, -15, -6, 3, 12])
    const f = prismAt(3)
    for (const side of [1, -1] as const) for (let i = -2; i <= 2; i++) expect(Math.abs(prismYaw(side, i, f))).toBe(0)
  })

  it('at full focus all ten meet at the one point ahead; wide open they end far apart', () => {
    const up = [0, 1, 0], meet = [TRIARCH_EYE[0], TRIARCH_EYE[1], TRIARCH_EYE[2] - PRISM_FOCUS_G]
    const ends = (t: number): number[][] => {
      const a = prismAt(t), out: number[][] = []
      for (const side of [1, -1] as const) for (let i = -2; i <= 2; i++) {
        const from = [side * TRIARCH_PRISM[0], TRIARCH_PRISM[1], TRIARCH_PRISM[2]], d = prismDir(from, meet, prismYaw(side, i, a), up, [0, 0, 0])
        expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 9)
        const far = Math.hypot(meet[0] - from[0], meet[1] - from[1], meet[2] - from[2])
        out.push([from[0] + d[0] * far, from[1] + d[1] * far, from[2] + d[2] * far])
      }
      return out
    }
    const spread = (pts: number[][]): number => Math.max(...pts.map((p) => Math.hypot(p[0] - meet[0], p[1] - meet[1], p[2] - meet[2])))
    expect(spread(ends(3))).toBeLessThan(1e-6)
    const s0 = spread(ends(0)), s1 = spread(ends(1)), s2 = spread(ends(2))
    expect(s0).toBeGreaterThan(10)
    expect(s1).toBeLessThan(s0)
    expect(s2).toBeLessThan(s1)
    // Turned toward starboard for a positive yaw.
    const d = prismDir([0, 0, 0], [0, 0, -10], 10, up, [0, 0, 0])
    expect(d[0]).toBeGreaterThan(0)
    expect(d[2]).toBeLessThan(0)
  })
})

describe('the reticle', () => {
  const count = (s: string, what: string): number => s.split(what).length - 1
  it('is ten coloured ticks closing on a ring, a hold bar under it', () => {
    const r0 = prismReticle(150, 110, 0)
    expect(count(r0, '<line')).toBe(10)
    for (const c of ['#8a4dff', '#2f7bff', '#2dff7a', '#ffd21f', '#ff2b2b']) expect(count(r0, `stroke="${c}"`)).toBe(2)
    // Red outermost at the design's spread of 120, violet a fifth of it.
    expect(r0).toContain('<line x1="270" y1="101" x2="270" y2="119" stroke="#ff2b2b"')
    expect(r0).toContain('<line x1="174" y1="101" x2="174" y2="119" stroke="#8a4dff"')
    expect(r0).toContain('r="58"')
    expect(r0).not.toContain('Z" fill="#ffffff"')
  })

  it('at three seconds is a solid diamond in a bright ring, every tick white, the bar full', () => {
    const r3 = prismReticle(150, 110, 3)
    expect(r3).toContain('r="9"')
    expect(r3).toContain('stroke-opacity="1" stroke-width="2.4"')
    expect(r3).toContain('Z" fill="#ffffff"')
    expect(count(r3, 'stroke="#ffffff" stroke-width="2.4" stroke-linecap="square"')).toBe(10)
    expect(r3).toContain('width="180" height="3" fill="#ffffff"/>')
  })
})

describe('the display', () => {
  const base = { w: 412, h: 915, speed: 0, step: 0, burn: 0, rounds: 9999, gunHeld: false, gunSpeed: 0, laserHeld: false, laserGlow: 0, laserT: 0 }
  const words = (s: string): string[] => [...s.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1])
  it('says only its plain words, in capitals, and never an instruction', () => {
    for (const size of [{ w: 412, h: 915 }, { w: 1440, h: 900 }]) {
      const w = words(triarchHudSvg({ ...base, ...size, speed: 128, step: 4 }))
      expect(w.filter((x) => !/^\d+$/.test(x)).sort()).toEqual(['CHAIN GUN', 'CORES', 'GIBSONS PER SECOND', 'LASER', 'THROTTLE'])
      expect(w).toContain('128')
      expect(w).toContain('9999')
    }
    expect(words(triarchHudSvg({ ...base, speed: 192, step: 4, burn: 1 }))).toContain('OVERBOOST')
  })

  it('keeps every part where it is whatever it shows: the same words at the same places at rest and on the overboost', () => {
    const at = (s: string): string[] => [...s.matchAll(/<text x="([\d.]+)" y="([\d.]+)"/g)].map((m) => `${m[1]},${m[2]}`)
    for (const size of [{ w: 412, h: 915 }, { w: 1440, h: 900 }]) {
      expect(at(triarchHudSvg({ ...base, ...size, speed: 192, step: 4, burn: 1, gunHeld: true, gunSpeed: 1, laserHeld: true, laserT: 3 }))).toEqual(at(triarchHudSvg({ ...base, ...size })))
    }
  })
})
