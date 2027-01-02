import { describe, expect, it } from 'vitest'
import { HORNET_COLOURS, HORNET_YELLOW, hornetBlockNamed, hornetColour, hornetTwo } from '../palette'
import { chevronFill, chevronSvg, chevronThick, speedDigits } from '../hud'
import { HORNET_TURBINE } from '../hornetVoice'

describe('the Hornet palette', () => {
  it('is yellow with no rare block, and for a block it has no row for', () => {
    expect(hornetColour(null)).toBe(HORNET_YELLOW)
    expect(hornetColour(0)).toBe(HORNET_YELLOW)
    expect(hornetColour(1)).toBe(HORNET_YELLOW)
    expect(HORNET_YELLOW.main).toBe('#ffb400')
  })
  it('has a row for each of the eight rare blocks, by block id', () => {
    expect(Object.keys(HORNET_COLOURS).map(Number).sort((a, b) => a - b)).toEqual([42, 43, 192, 193, 194, 195, 196, 197])
    expect(hornetColour(197).main).toBe('#F7931A')
    expect(hornetColour(196).chrome).toBe(true)
    for (const c of Object.values(HORNET_COLOURS)) expect(c.main).toMatch(/^#[0-9a-fA-F]{6}$/)
  })
  it('keeps fine print readable: a dark accent gives way to near white', () => {
    expect(hornetTwo(hornetColour(193))).toBe('#e9edf3')
    expect(hornetTwo(hornetColour(197))).toBe('#fff1c2')
    expect(hornetTwo(HORNET_YELLOW)).toBe('#e9edf3')
  })
  it('reads a preview colour by name or id', () => {
    expect(hornetBlockNamed('voidpearl')).toBe(193)
    expect(hornetBlockNamed('Genesis')).toBe(197)
    expect(hornetBlockNamed('singularity')).toBe(196)
    expect(hornetBlockNamed('42')).toBe(42)
    expect(hornetBlockNamed('nothing')).toBeNull()
    expect(hornetBlockNamed('')).toBeNull()
  })
})

describe('the Chevron', () => {
  it('is a hairline at rest and swells most in the last third', () => {
    expect(chevronThick(0, 1.6, 34)).toBeCloseTo(1.6)
    expect(chevronThick(1, 1.6, 34)).toBeCloseTo(34)
    const third = chevronThick(1 / 3, 1.6, 34) - 1.6, last = 34 - chevronThick(2 / 3, 1.6, 34)
    expect(last).toBeGreaterThan(third)
  })
  it('dims at most two leading zeros', () => {
    expect(speedDigits(64)).toEqual({ dim: '0', lit: '64' })
    expect(speedDigits(0)).toEqual({ dim: '00', lit: '0' })
    expect(speedDigits(128)).toEqual({ dim: '', lit: '128' })
  })
  it('takes the rare colour on its edge only near the top', () => {
    const c = hornetColour(193)
    const slow = chevronSvg({ w: 390, h: 844, speed: 64, top: 128, colour: c })
    const fast = chevronSvg({ w: 390, h: 844, speed: 128, top: 128, colour: c })
    expect(slow).not.toContain(`stroke="${c.main}" stroke-width="2.5"`)
    expect(fast).toContain(`stroke="${c.main}" stroke-width="2.5"`)
    expect(chevronFill(HORNET_YELLOW)).toBe('#ffc400')
    // No words but G/S.
    expect(fast.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).toBe('128 G/S')
  })
  it('on a phone stands the whole unit above a pad under the digits (keepAbove: JUMP over LOOK)', () => {
    const digitsY = (svg: string): number => Number(/<text x="[\d.]+" y="([\d.]+)"/.exec(svg)![1])
    const free = chevronSvg({ w: 390, h: 844, speed: 0, top: 128, colour: HORNET_YELLOW, clearBottom: 0.14 })
    const kept = chevronSvg({ w: 390, h: 844, speed: 0, top: 128, colour: HORNET_YELLOW, clearBottom: 0.14, keepAbove: 553 })
    // The pips' foot (0.385 of the digits' size under their baseline, 46 px at this size) clears the pad's top.
    expect(digitsY(kept) + 46 * 0.385).toBeLessThanOrEqual(553)
    expect(digitsY(kept)).toBeLessThan(digitsY(free))
    // A pad well under the unit changes nothing.
    expect(chevronSvg({ w: 390, h: 844, speed: 0, top: 128, colour: HORNET_YELLOW, clearBottom: 0.14, keepAbove: 800 })).toBe(free)
  })
  it('wide, lifts the whole unit just clear of a control under the digits (a vehicle\'s EXIT), and only then', () => {
    const digitsY = (svg: string): number => Number(/<text x="[\d.]+" y="([\d.]+)"/.exec(svg)![1])
    const free = chevronSvg({ w: 780, h: 360, speed: 0, top: 128, colour: HORNET_YELLOW })
    const s = Math.min(780 / 1440, 360 / 900), size = 46 * s
    const kept = chevronSvg({ w: 780, h: 360, speed: 0, top: 128, colour: HORNET_YELLOW, keepAbove: 310 })
    expect(digitsY(kept) + size * 0.385).toBeLessThanOrEqual(310 - 8 * s + 0.1)
    expect(digitsY(kept)).toBeLessThan(digitsY(free))
    expect(chevronSvg({ w: 780, h: 360, speed: 0, top: 128, colour: HORNET_YELLOW, keepAbove: 359 })).toBe(free)
    // One group round it all, for the page to measure.
    expect(free.startsWith('<defs>')).toBe(true)
    expect(free).toContain('<g class="hud-readout">')
  })
})

describe('the Turbine engine', () => {
  it('follows the sound designer\'s curves', () => {
    expect(HORNET_TURBINE.rate(0)).toBeCloseTo(0.5)
    expect(HORNET_TURBINE.rate(1)).toBeCloseTo(2)
    expect(HORNET_TURBINE.rate(0.5)).toBeCloseTo(1.08, 1)
    expect(HORNET_TURBINE.cutoff(0)).toBeCloseTo(700)
    expect(HORNET_TURBINE.cutoff(1)).toBeCloseTo(18000)
    expect(HORNET_TURBINE.gain(0)).toBeCloseTo(0.32)
    expect(HORNET_TURBINE.gain(1)).toBeCloseTo(1)
  })
})
