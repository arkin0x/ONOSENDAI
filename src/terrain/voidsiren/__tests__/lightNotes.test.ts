import { describe, expect, it } from 'vitest'
import { GIVE_WAY, RIPPLES, alive, began, brightness, colourOf, lifeOf, looksOld, pitchOf, sink, swell, type LightNote, type Ripple } from '../lightNotes'

const note = (at: number, midi = 71): LightNote => ({ midi, at, x: 0.5, y: 0.4, lasts: 2 })

describe('the light of the Voidsiren\'s notes', () => {
  it('swells in, never flashes, and is gone with its sound', () => {
    const [r] = began([], note(0))
    expect(brightness(r, 0)).toBe(0)
    expect(brightness(r, 40)).toBeLessThan(0.15)
    expect(brightness(r, 250)).toBeGreaterThan(0.7)
    expect(brightness(r, 1500)).toBeLessThan(brightness(r, 600))
    expect(brightness(r, lifeOf(r) * 1000)).toBe(0)
    expect(alive(r, lifeOf(r) * 1000 + 1)).toBe(false)
  })
  it('never holds more than eight, and the oldest gives way softly', () => {
    let list: Ripple[] = []
    for (let i = 0; i < 30; i++) { list = began(list, note(i * 30, 71 + (i % 19))); expect(list.length).toBeLessThanOrEqual(RIPPLES) }
    list = []
    for (let i = 0; i < RIPPLES; i++) list = began(list, note(i * 200))
    const oldest = list[0]
    expect(oldest.gone).toBe((RIPPLES - 1) * 200)
    const t = oldest.gone as number
    expect(brightness(oldest, t + 20)).toBeGreaterThan(0.5 * brightness({ ...oldest, gone: null }, t + 20))
    expect(brightness(oldest, t + GIVE_WAY * 1000)).toBe(0)
  })
  it('all brought up together rise from where they were, hold, and go: nothing jumps, never more than eight', () => {
    let list: Ripple[] = []
    for (const [i, m] of [72, 76, 79, 84].entries()) list = began(list, note(i * 300, m))
    const now = 1500, was = list.map((r) => brightness(r, now)), all = swell(list, [72, 76, 79, 84, 88, 91, 93, 95, 96].map((m) => note(now, m)), now, now + 3000)
    expect(all).toHaveLength(RIPPLES)
    expect(all.slice(0, 4).map((r) => brightness(r, now))).toEqual(was)
    for (const r of all.slice(4)) expect(brightness(r, now)).toBe(0)
    let before = all.map((r) => brightness(r, now))
    for (let t = now; t < now + 4000; t += 33) { const b = all.map((r) => brightness(r, t)); b.forEach((v, i) => expect(Math.abs(v - before[i])).toBeLessThan(0.1)); before = b }
    for (const r of all) { expect(brightness(r, now + 2500)).toBe(1); expect(alive(r, now + 4001)).toBe(false) }
    expect(sink(1, true, 10, 0.6)).toBeLessThan(1)
    // They draw in around the instrument without a jump, then open slowly.
    for (const r of all) {
      expect(looksOld(r, now, 0.5)).toBeCloseTo((now - r.at) / 1000, 5)
      for (let t = now; t < now + 3000; t += 33) expect(Math.abs(looksOld(r, t + 33, 0.5) - looksOld(r, t, 0.5))).toBeLessThan(0.12)
      expect(looksOld(r, now + 2500, 0.5)).toBeGreaterThan(looksOld(r, now + 1200, 0.5))
    }
  })
  it('every number it hands the picture is finite, whatever it is given', () => {
    const odd = began([], { midi: NaN, at: 0, x: 0.5, y: 0.5, lasts: 0 })[0]
    for (const v of [brightness(odd, 100), lifeOf(odd), pitchOf(60, 71, 71), ...colourOf(200, 71, 89), sink(0.5, true, 1e9), sink(0.5, false, -3)]) expect(Number.isFinite(v)).toBe(true)
  })
  it('the colours run from teal to magenta, and the world sinks and comes back', () => {
    const [lr, lg, lb] = colourOf(71, 71, 89), [hr, , hb] = colourOf(89, 71, 89)
    expect(lg).toBeGreaterThan(lr); expect(lb).toBeGreaterThan(lr); expect(hr).toBeGreaterThan(0.8); expect(hb).toBeGreaterThan(0.4)
    let d = 0
    for (let i = 0; i < 60; i++) d = sink(d, true, 1 / 30)
    expect(d).toBeGreaterThan(0.95)
    for (let i = 0; i < 300; i++) d = sink(d, false, 1 / 30)
    expect(d).toBe(0)
  })
})
