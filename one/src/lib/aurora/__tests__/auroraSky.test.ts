/**
 * auroraSky.test.ts - the sky's numbers (owner's rulings of 2026-12-15): at most 0.10 luminance with the shimmer at its
 * peak, 1/16 at the horizon and below, a shimmer of at most 8% with no part quicker than 10 s and none under reduced
 * motion, a fade in OKLab from the colour drawn at the moment, and one change a minute, the newest waiting.
 */

import { describe, expect, it } from 'vitest'
import {
  BLACK, CHANGE_FADE_MS, CHANGE_GAP_MS, ChangeGate, ENTER_FADE_MS, ENTER_READ_MS, HORIZON, LUMINANCE_CAP, SHIMMER, SHIMMER_PARTS, cappedZenith, fadeAt, fadeDone, fadeToward, hexToLin, skyFadeMs,
  luminance, mixOklab, shimmerAt, skyFactor, type Shown,
} from '../auroraSky'

describe('the sky (§8.8.9)', () => {
  it('never passes 0.10 luminance, shimmer at its peak included; a dark colour is drawn as written', () => {
    for (const c of ['#ffffff', '#ffff00', '#00ff00', '#3a2fd0', '#ff4f7b', '#1f6fff']) {
      const z = cappedZenith(c)
      expect(luminance(z) * (1 + SHIMMER)).toBeLessThanOrEqual(LUMINANCE_CAP + 1e-9)
    }
    expect(cappedZenith('#100820')).toEqual(hexToLin('#100820'))
    // The hue kept: the channels in the same ratio.
    const z = cappedZenith('#ff8000')
    const c = hexToLin('#ff8000')
    expect(z[1] / z[0]).toBeCloseTo(c[1] / c[0], 9)
  })

  it('falls to 1/16 at the horizon and below, and is whole overhead', () => {
    expect(HORIZON).toBe(1 / 16)
    expect(skyFactor(0)).toBe(HORIZON)
    expect(skyFactor(-1)).toBe(HORIZON)
    expect(skyFactor(Math.PI / 2)).toBeCloseTo(1, 12)
    expect(skyFactor(0.3)).toBeGreaterThan(HORIZON)
    expect(skyFactor(0.3)).toBeLessThan(skyFactor(0.6))
  })

  it('shimmers by at most 8%, no part quicker than 10 s, and not at all under reduced motion', () => {
    for (const [, period] of SHIMMER_PARTS) expect(period).toBeGreaterThanOrEqual(10)
    expect(SHIMMER_PARTS.reduce((s, [w]) => s + w, 0)).toBeCloseTo(1, 12)
    let lo = Infinity
    let hi = -Infinity
    for (let t = 0; t < 600; t += 0.25) { const v = shimmerAt(t); lo = Math.min(lo, v); hi = Math.max(hi, v) }
    expect(hi).toBeLessThanOrEqual(1 + SHIMMER)
    expect(lo).toBeGreaterThanOrEqual(1 - SHIMMER)
    expect(shimmerAt(123.4, true)).toBe(1)
  })

  it('fades in OKLab from the colour drawn at the moment, never jumping', () => {
    const red = hexToLin('#ff0000')
    const blue = hexToLin('#0000ff')
    const f = fadeToward(null, red, 0, 60_000)
    expect(fadeAt(f, 0)).toEqual(BLACK)
    expect(fadeAt(f, 60_000)).toEqual(red)
    expect(fadeDone(f, 59_999)).toBe(false)
    const mid = fadeAt(f, 30_000)
    const g = fadeToward(f, blue, 30_000, 60_000)
    expect(fadeAt(g, 30_000)).toEqual(mid)
    expect(fadeToward(g, blue, 40_000, 60_000)).toBe(g)
    const m = mixOklab(red, blue, 0.5)
    expect(m.every((v) => v >= 0 && v <= 1)).toBe(true)
  })
})

const S = (color: string, placed = 1): Shown => ({ color, placed, c: 'a'.repeat(64) } as Shown)

describe('one change a minute (§8.8.10)', () => {
  it('a first meet is at once; a sooner change waits; the newest waiting is the one applied', () => {
    const g = new ChangeGate()
    expect(g.offer('o', S('#111111'), 0)!.color).toBe('#111111')
    expect(g.offer('o', S('#222222'), 10_000)!.color).toBe('#111111')
    expect(g.offer('o', S('#333333'), 20_000)!.color).toBe('#111111')
    expect(g.nextDue()).toBe(CHANGE_GAP_MS)
    expect(g.tick(59_999)).toBe(false)
    expect(g.tick(60_000)).toBe(true)
    expect(g.applied('o')!.color).toBe('#333333')
    // A minute after that, a change is applied as it comes.
    expect(g.offer('o', S('#444444'), 120_000)!.color).toBe('#444444')
  })

  it('a pick-up waits its minute too; the same thing again is no change', () => {
    const g = new ChangeGate()
    g.offer('o', S('#111111'), 0)
    expect(g.offer('o', null, 5_000)!.color).toBe('#111111')
    expect(g.offer('o', S('#111111'), 6_000)!.color).toBe('#111111')
    expect(g.nextDue()).toBeNull()
    g.offer('o', null, 7_000)
    g.tick(60_000)
    expect(g.applied('o')).toBeNull()
  })

  it('a first meet with nothing standing is no change: what follows is applied at once', () => {
    const g = new ChangeGate()
    expect(g.offer('o', null, 0)).toBeNull()
    expect(g.offer('o', S('#111111'), 3_000)!.color).toBe('#111111')
    expect(g.nextDue()).toBeNull()
  })

  it('set applies at once (the viewer\'s own): a pick-up a second after placing, nothing left waiting', () => {
    const g = new ChangeGate()
    expect(g.set('me', S('#111111'), 0)!.color).toBe('#111111')
    expect(g.set('me', null, 1_000)).toBeNull()
    expect(g.applied('me')).toBeNull()
    expect(g.nextDue()).toBeNull()
    expect(g.set('me', S('#222222'), 2_000)!.color).toBe('#222222')
    // A change that was waiting is dropped by it.
    g.offer('o', S('#111111'), 0)
    g.offer('o', S('#333333'), 5_000)
    expect(g.set('o', null, 6_000)).toBeNull()
    expect(g.nextDue()).toBeNull()
    expect(g.tick(120_000)).toBe(false)
    expect(g.applied('o')).toBeNull()
  })

  it('an owner let go is met anew', () => {
    const g = new ChangeGate()
    g.offer('o', S('#111111'), 0)
    g.forget('o')
    expect(g.owners()).toEqual([])
    expect(g.offer('o', S('#222222'), 1_000)!.color).toBe('#222222')
  })

  it('mixOklab writes into the frame loop\'s own array when given one, the same colour as a new one', () => {
    const out: [number, number, number] = [0, 0, 0]
    const a = hexToLin('#3a2fd0')
    const b = hexToLin('#ffb020')
    for (const t of [0, 0.25, 0.5, 1]) {
      const into = mixOklab(a, b, t, out)
      expect(into).toBe(out)
      expect([...into]).toEqual([...mixOklab(a, b, t)])
    }
  })
})

describe('how fast the sky fades (skyFadeMs)', () => {
  const M = { entered: 1, room: 'r', viewing: false, acted: 0 }
  it('5 s while a room was just entered, 60 s for a change after that', () => {
    const a = skyFadeMs({ ...M, entered: 0, at: -Infinity }, M, 1_000)
    expect(a).toEqual({ ms: ENTER_FADE_MS, at: 1_000 })
    expect(skyFadeMs({ ...M, at: 1_000 }, M, 1_000 + ENTER_READ_MS - 1).ms).toBe(ENTER_FADE_MS)
    expect(skyFadeMs({ ...M, at: 1_000 }, M, 1_000 + ENTER_READ_MS).ms).toBe(CHANGE_FADE_MS)
  })

  it('your own placing or pick-up: 5 s, however long after the room was entered (a slow signer), and only that step', () => {
    const was = { ...M, at: 1_000 }
    const mine = skyFadeMs(was, { ...M, acted: 1 }, 500_000)
    expect(mine.ms).toBe(ENTER_FADE_MS)
    // It opens no window: the entering's time is kept, so the very next change is slow.
    expect(mine.at).toBe(1_000)
    expect(skyFadeMs({ ...M, acted: 1, at: mine.at }, { ...M, acted: 1 }, 500_500).ms).toBe(CHANGE_FADE_MS)
  })
})
