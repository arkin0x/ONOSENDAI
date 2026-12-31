/** The REMOVE BEFORE FLIGHT tag hangs and swings like the real thing (owner, 2026-12-31: "it looks like it's T-posing"). */
import { describe, expect, it } from 'vitest'
import { minOut, tagAxes, tagState, tagStep, toPlate, type TagFeel, type TagState } from '../tagSwing'

const tip = (62 * Math.PI) / 180
const run = (s: TagState, secs: number, f: (t: number) => TagFeel): { s: TagState; lowest: number; most: number } => {
  let lowest = Infinity, most = 0
  const rest = tagState(tip).d
  for (let t = 0; t < secs; t += 1 / 60) {
    s = tagStep(s, 1 / 60, f(t), tip)
    lowest = Math.min(lowest, s.d[2])
    most = Math.max(most, Math.hypot(s.d[0] - rest[0], s.d[1] - rest[1], s.d[2] - rest[2]))
  }
  return { s, lowest, most }
}
const still: TagFeel = { lean: 0, speed: 0, air: false, key: 0 }

describe('the tag', () => {
  it('hangs down from the ring, laid on the dash face, a little off square', () => {
    const d = tagState(tip).d
    const down = toPlate([0, -1, 0], tip)
    expect(d[0] * down[0] + d[1] * down[1] + d[2] * down[2]).toBeGreaterThan(0.5)
    expect(d[2]).toBeCloseTo(minOut())
    expect(Math.abs(d[0])).toBeGreaterThan(0.05)
    // its face out of the dash, its length down d
    const a = tagAxes(d)
    expect(a.z[2]).toBeGreaterThan(0.8)
    expect(a.y[0] * -d[0] + a.y[1] * -d[1] + a.y[2] * -d[2]).toBeCloseTo(1)
  })
  it('at rest stays still', () => {
    const r = run(tagState(tip), 3, () => still)
    expect(r.most).toBeLessThan(1e-6)
  })
  it('lags a lean, then settles back', () => {
    const r = run(tagState(tip), 1.2, (t) => ({ ...still, lean: Math.min(0.55, t * 2) }))
    expect(r.most).toBeGreaterThan(0.08)
    const back = run(r.s, 6, () => ({ ...still, lean: 0.55 }))
    const rest = tagState(tip).d
    expect(Math.hypot(back.s.d[0] - rest[0], back.s.d[1] - rest[1], back.s.d[2] - rest[2])).toBeLessThan(0.02)
  })
  it('flicks on a landing, and never goes into the dash face', () => {
    let s = run(tagState(tip), 0.2, () => ({ ...still, air: true })).s
    const r = run(s, 2, () => still)
    expect(r.most).toBeGreaterThan(0.1)
    expect(r.lowest).toBeGreaterThanOrEqual(minOut() - 1e-9)
    s = r.s
  })
  it('under ACCEL stays trailed back along the face (it already lies back), and swings from the key turning', () => {
    const r = run(tagState(tip), 1, (t) => ({ ...still, speed: t * 60 }))
    expect(r.lowest).toBeGreaterThanOrEqual(minOut() - 1e-9)
    expect(r.s.d[1]).toBeLessThan(-0.8)
    const k = run(tagState(tip), 0.6, (t) => ({ ...still, key: -Math.min(1, t / 0.3) * (Math.PI / 2) }))
    expect(k.most).toBeGreaterThan(0.02)
  })
  it('on the Hornet\'s level panel: lies back toward the rider a little off square, a lean swings it part way, it settles', () => {
    const level = [1, 0, 0, 0, 0, -1, 0, 1, 0]
    let s = tagState(level)
    expect(s.d[1]).toBeLessThan(-0.6)
    expect(Math.abs(s.d[0])).toBeGreaterThan(0.1)
    const rest = s.d
    let most = 0
    for (let t = 0; t < 1.5; t += 1 / 60) { s = tagStep(s, 1 / 60, { ...still, lean: Math.min(0.55, t * 2) }, level); most = Math.max(most, Math.acos(Math.max(-1, Math.min(1, s.d[0] * rest[0] + s.d[1] * rest[1] + s.d[2] * rest[2])))) }
    expect(most).toBeGreaterThan(0.1)
    expect(most).toBeLessThan(1.1)
    for (let t = 0; t < 6; t += 1 / 60) s = tagStep(s, 1 / 60, { ...still, lean: 0.55 }, level)
    expect(Math.hypot(s.d[0] - rest[0], s.d[1] - rest[1], s.d[2] - rest[2])).toBeLessThan(0.02)
  })
})

describe('the ring and the tag, two links', () => {
  const angle = (a: number[], b: number[]): number => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
  it('at rest hang still at an odd angle to each other, each a little twisted', () => {
    const s = tagState(tip)
    expect(angle(s.r, s.d)).toBeGreaterThan(0.25)
    expect(s.tw[0]).not.toBeCloseTo(s.tw[1], 1)
    const r = run(s, 3, () => still)
    expect(angle(r.s.r, s.r)).toBeLessThan(1e-6)
  })
  it('swing apart: over a lean and a landing the angle between them keeps changing, and the ring never folds into the key', () => {
    let s = tagState(tip)
    const gaps: number[] = []
    let lowest = Infinity
    for (let t = 0; t < 2.5; t += 1 / 60) {
      const f = { ...still, lean: Math.min(0.55, t * 2), air: t > 1.2 && t < 1.5 }
      s = tagStep(s, 1 / 60, f, tip)
      gaps.push(angle(s.r, s.d))
      lowest = Math.min(lowest, s.r[2])
    }
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.2)
    expect(lowest).toBeGreaterThanOrEqual(-0.3 - 1e-9)
    expect(Math.max(...s.tw.map(Math.abs))).toBeLessThanOrEqual(0.9)
  })
})
