/**
 * swarmFlight.test.ts - one missile's flight (DESIGN-2026-12-16 §2.1, §2.2;
 * owner, 2026-12-16: "the timing to feel really consistent and mechanical,
 * but the trajectory ... a little chaotic and wobbly"): the flight time is
 * the formula's own, never random; the chaos is in the path only; every path
 * ends at its target; reduced motion flies straight with no wobble.
 */

import { describe, expect, it } from 'vitest'
import { DEFAULT_TUNING, FLIGHT_MAX_S, FLIGHT_MIN_S, PATH_FLOATS, flightTime, frameOf, launcherAt, pathPoint, pathU, planFlight, type Vec3 } from '../swarmFlight'
import * as tuning from '../swarmTuning'

const look = [0.2, -0.3, 1]
const frame = frameOf(look)
const eye: Vec3 = [10, 20, 10]
const target: Vec3 = [14, 12, 40]

function fly(seed: number, side: 1 | -1 = 1, reduced = false): { p: Float32Array; tf: number } {
  const p = new Float32Array(PATH_FLOATS)
  const p0 = launcherAt(eye, frame, side, [0, 0, 0])
  const tf = planFlight(p, 0, { p0, p3: target, frame, side, launchS: 5, seed, reduced })
  return { p, tf }
}

describe('timing: mechanical', () => {
  it('the flight time is the formula\'s, 0.55 s + D / 45, held to 0.7 to 2.0 s, and the same for every seed', () => {
    expect(flightTime(0)).toBe(FLIGHT_MIN_S)
    expect(flightTime(45)).toBeCloseTo(1.55)
    expect(flightTime(1000)).toBe(FLIGHT_MAX_S)
    const times = new Set<number>()
    for (let seed = 1; seed < 200; seed++) times.add(fly(seed).tf)
    expect(times.size).toBe(1)
  })

  it('there is no timing tunable: the preview\'s sliders change the path only', () => {
    expect(Object.keys(DEFAULT_TUNING).sort()).toEqual(['angleChaos', 'approach', 'correction', 'exponent', 'flightBase', 'lengthChaos', 'sideBias', 'speed', 'sweep', 'wobble', 'wobbleGrowth'])
    const keys = tuning.TUNING_SLIDERS.map((s) => s.key)
    expect(keys).not.toContain('jitter')
    expect(keys).not.toContain('timing')
    expect(keys).not.toContain('cadence')
  })
})

describe('the path: chaotic, but always to its target', () => {
  it('each seed sweeps its own way out of the pack, and every one ends where it aimed', () => {
    const sweeps = new Set<string>()
    for (let seed = 1; seed < 60; seed++) {
      const { p } = fly(seed, seed % 2 ? 1 : -1)
      sweeps.add([p[4], p[5], p[6]].map((v) => v.toFixed(2)).join(','))
      const end = pathPoint(p, 0, 1, [0, 0, 0])
      for (let a = 0; a < 3; a++) expect(end[a]).toBeCloseTo(target[a], 5)
      // It leaves its own launcher.
      const start = pathPoint(p, 0, 0, [0, 0, 0])
      for (let a = 0; a < 3; a++) expect(start[a]).toBeCloseTo(p[a], 5)
    }
    expect(sweeps.size).toBeGreaterThan(50)
  })

  it('the swarm still heads where the reticle points: halfway along, every missile is nearer the target than it began', () => {
    for (let seed = 1; seed < 100; seed++) {
      const { p } = fly(seed)
      const mid = pathPoint(p, 0, pathU(0.6, 1), [0, 0, 0])
      const d0 = Math.hypot(p[0] - target[0], p[1] - target[1], p[2] - target[2])
      const d1 = Math.hypot(mid[0] - target[0], mid[1] - target[1], mid[2] - target[2])
      expect(d1).toBeLessThan(d0)
    }
  })

  it('most fly out on their own side, some cross over', () => {
    let own = 0
    for (let seed = 1; seed < 400; seed++) {
      const { p } = fly(seed, 1)
      const out = [p[4] - p[0], p[5] - p[1], p[6] - p[2]]
      if (out[0] * frame.R[0] + out[1] * frame.R[1] + out[2] * frame.R[2] > 0) own++
    }
    expect(own / 399).toBeGreaterThan(0.6)
    expect(own / 399).toBeLessThan(0.97)
  })
})

describe('reduced motion', () => {
  it('flies nearly straight: no sweep (P1 two cells ahead), no jitter, no wobble, no correction; the same time', () => {
    const { p, tf } = fly(9, 1, true)
    for (let a = 0; a < 3; a++) expect(p[4 + a]).toBeCloseTo(p[a] + 2 * frame.F[a], 5)
    expect([p[16], p[17], p[18], p[19]]).toEqual([0, 0, 0, 0])
    expect(tf).toBe(fly(9).tf)
  })
})
