/**
 * keySteer.test.ts - A and D steer the Hornet like a racing game's keys (lib/ships/ground/keySteer.ts): a tap at 128 g/s
 * turns it only a few degrees, a hold winds up, let go it comes back, the other key runs it back through center.
 */
import { describe, expect, it } from 'vitest'
import { HORNET } from '../../shipDef'
import { keySteerOut, keySteerStep, type KeySteerState } from '../keySteer'
import { steerRate } from '../ride'

const g = HORNET.ground!
const k = g.steer.keys!
const DT = 1 / 60
/** Degrees of heading from holding `held` for each [seconds, held] in turn at `v` g/s, and then 1 s let go. */
function turn(v: number, plan: Array<[number, number]>): { deg: number; most: number } {
  const s: KeySteerState = { wind: 0 }
  let yaw = 0, most = 0
  for (const [secs, held] of [...plan, [1, 0] as [number, number]]) for (let t = 0; t < secs - 1e-9; t += DT) {
    keySteerStep(s, held, DT, k)
    const out = keySteerOut(s, k)
    most = Math.max(most, Math.abs(out))
    yaw += steerRate(out, v, g) * DT
  }
  return { deg: (yaw * 180) / Math.PI, most }
}

describe('keys steer the Hornet', () => {
  it('tuned (prints the numbers)', () => {
    const rows = {
      tap128: turn(128, [[0.08, 1]]).deg, tap64: turn(64, [[0.08, 1]]).deg, twoTaps128: turn(128, [[0.08, 1], [0.1, 0], [0.08, 1]]).deg,
      hold1s128: turn(128, [[1, 1]]).deg, hold1s64: turn(64, [[1, 1]]).deg, hold025s128: turn(128, [[0.25, 1]]).deg,
    }
    console.log(JSON.stringify(Object.fromEntries(Object.entries(rows).map(([a, b]) => [a, Math.round(b * 10) / 10]))))
  })
  it('a tap at 128 g/s turns it only a few degrees, and two taps add up', () => {
    const one = turn(128, [[0.08, 1]]).deg, two = turn(128, [[0.08, 1], [0.1, 0], [0.08, 1]]).deg
    expect(one).toBeGreaterThan(0.2)
    expect(one).toBeLessThan(3)
    expect(two).toBeGreaterThan(one * 1.6)
  })
  it('held, it winds up over its rise, eased: slow at first', () => {
    const s: KeySteerState = { wind: 0 }
    for (let t = 0; t < k.rise / 2; t += DT) keySteerStep(s, 1, DT, k)
    expect(keySteerOut(s, k)).toBeLessThan(0.45)
    for (let t = 0; t < k.rise; t += DT) keySteerStep(s, 1, DT, k)
    expect(keySteerOut(s, k)).toBe(1)
  })
  it('let go, back to center within its fall; the other key through center at the reversal', () => {
    const s: KeySteerState = { wind: 1 }
    for (let t = 0; t < k.fall + DT; t += DT) keySteerStep(s, 0, DT, k)
    expect(s.wind).toBe(0)
    s.wind = 1
    let t = 0
    while (s.wind > 0) { keySteerStep(s, -1, DT, k); t += DT }
    expect(t).toBeLessThan(k.reverse + 2 * DT)
  })
})
