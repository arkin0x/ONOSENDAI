/**
 * swarmFlight.test.ts - one missile's flight (DESIGN-2026-12-16 §2.1, §2.2;
 * owner, 2026-12-16: "the timing to feel really consistent and mechanical,
 * but the trajectory ... a little chaotic and wobbly"): the flight time is
 * the formula's own, never random; the chaos is in the path only; every path
 * ends at its target; reduced motion flies straight with no wobble.
 */

import { describe, expect, it } from 'vitest'
import { DASH_MAX_S, DEFAULT_TUNING, FLIGHT_MAX_S, FLIGHT_MIN_S, PATH_FLOATS, dashTime, drawnPoint, flightTime, frameOf, impactOf, launcherAt, pathPoint, pathU, planFlight, setDash, type Vec3 } from '../swarmFlight'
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
  it('the flight time is the formula\'s, 0.3 s + D / 45 (owner, 2026-12-17), held to 0.7 to 2.0 s, and the same for every seed', () => {
    expect(DEFAULT_TUNING.flightBase).toBe(0.3)
    expect([FLIGHT_MIN_S, FLIGHT_MAX_S]).toEqual([0.7, 2])
    expect(flightTime(0)).toBe(FLIGHT_MIN_S)
    // Held to 0.7 s up to 18 cells; past that, 0.25 s sooner than it was.
    expect(flightTime(18)).toBeCloseTo(0.7)
    expect(flightTime(45)).toBeCloseTo(1.3)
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

describe('never a loop (owner, 2026-12-16 after his preview test: "little swirlies in looped loops")', () => {
  /** Segments ab and cd cross (properly) in the plane. */
  const crosses = (a: number[], b: number[], c: number[], d: number[]): boolean => {
    const o = (p: number[], q: number[], r: number[]): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0
  }
  const looks = [[0, 0, 1], [0.2, -0.3, 1], [1, 0.4, -0.2], [0, -1, 0.01], [-0.6, 0.8, 0.3]]
  const reaches = [3, 5, 9, 16, 30, 60]
  /**
   * A loop the eye can see: the curve, as drawn on the screen, crosses itself round a piece at least LOOP_RAD across
   * (about 1.2 degrees, some 20 pixels on a 1080-line screen). A curve flying straight away from the eye can fold over
   * by a pixel or two in perspective; that is no loop.
   */
  const LOOP_RAD = 0.02
  const N = 240

  /** Every sampled flight, drawn by `at` (u to a world point), checked: its progress along the axis and its loops. */
  function sweep(at: (p: Float32Array, u: number, q: number[]) => void): { paths: number; back: string[]; loops: string[] } {
    const q = [0, 0, 0]
    let paths = 0
    const back: string[] = []
    const loops: string[] = []
    for (const lk of looks) {
      const f = frameOf(lk)
      for (const D of reaches) for (let seed = 1; seed <= 24; seed++) for (const side of [1, -1] as const) {
        // A target D along the look, nudged off it a little by the seed, as the scatter does.
        const off = ((seed * 37) % 11) / 11 - 0.5
        const t: Vec3 = [f.F[0] * D + f.R[0] * off * 3, f.F[1] * D + f.R[1] * off * 3, f.F[2] * D + f.R[2] * off * 3]
        const p = new Float32Array(PATH_FLOATS)
        const p0 = launcherAt([0, 0, 0], f, side, [0, 0, 0])
        planFlight(p, 0, { p0, p3: t, frame: f, side, launchS: 0, seed: seed * 7919 + D, tuning: DEFAULT_TUNING })
        const ax = [t[0] - p0[0], t[1] - p0[1], t[2] - p0[2]]
        const L = Math.hypot(ax[0], ax[1], ax[2])
        for (let k = 0; k < 3; k++) ax[k] /= L
        const prog: number[] = []
        const screen: number[][] = []
        for (let i = 0; i <= N; i++) {
          at(p, i / N, q)
          prog.push((q[0] - p0[0]) * ax[0] + (q[1] - p0[1]) * ax[1] + (q[2] - p0[2]) * ax[2])
          // As the eye sees it: in perspective along the look, once a cell in front of it.
          const d = q[0] * f.F[0] + q[1] * f.F[1] + q[2] * f.F[2]
          screen.push(d > 1 ? [(q[0] * f.R[0] + q[1] * f.R[1] + q[2] * f.R[2]) / d, (q[0] * f.V[0] + q[1] * f.V[1] + q[2] * f.V[2]) / d] : [])
        }
        const name = `look ${lk} D ${D} seed ${seed} side ${side}`
        // Forward progress: one low point (the sweep), rising from there to the end.
        let low = 0
        for (let i = 1; i <= N; i++) if (prog[i] < prog[low]) low = i
        for (let i = low + 1; i <= N; i++) if (prog[i] < prog[i - 1] - 1e-6 * L) { back.push(`${name} u ${i / N}`); break }
        // Drawn: no loop the eye could see.
        const ok = (i: number): boolean => screen[i].length > 0 && screen[i + 1].length > 0
        let looped = false
        for (let i = 0; i < N && !looped; i++) for (let j = i + 2; j < N && ok(i); j++) {
          if (!ok(j) || !crosses(screen[i], screen[i + 1], screen[j], screen[j + 1])) continue
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
          for (let k = i; k <= j + 1; k++) { x0 = Math.min(x0, screen[k][0]); x1 = Math.max(x1, screen[k][0]); y0 = Math.min(y0, screen[k][1]); y1 = Math.max(y1, screen[k][1]) }
          if (Math.max(x1 - x0, y1 - y0) >= LOOP_RAD) { looped = true; break }
        }
        if (looped) loops.push(name)
        paths++
      }
    }
    return { paths, back, loops }
  }

  it('along the way to the target, the progress falls only through the sweep, then only rises; drawn, no loop', () => {
    const { paths, back, loops } = sweep((p, u, q) => { drawnPoint(p, 0, u, DEFAULT_TUNING.wobbleGrowth, q) })
    expect(paths).toBe(looks.length * reaches.length * 24 * 2)
    expect(back.slice(0, 5)).toEqual([])
    expect(loops.slice(0, 5)).toEqual([])
  })

  it('the check sees the old corkscrew wobble\'s loops (the one the owner saw), so it means something', () => {
    const { loops } = sweep((p, u, q) => {
      // The old path: the curve, and a wobble at twice the amplitude round both axes at once (19 and 23 waves).
      const amp = p[19]
      p[19] = 0
      drawnPoint(p, 0, u, DEFAULT_TUNING.wobbleGrowth, q)
      p[19] = amp
      const ax = [p[12] - p[0] + 1e-4, p[13] - p[1] + 1e-4, p[14] - p[2] + 1e-4]
      const n = Math.hypot(ax[0], ax[1], ax[2]); for (let k = 0; k < 3; k++) ax[k] /= n
      const a = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
      const o1 = [ax[1] * a[2] - ax[2] * a[1], ax[2] * a[0] - ax[0] * a[2], ax[0] * a[1] - ax[1] * a[0]]
      const m = Math.hypot(o1[0], o1[1], o1[2]); for (let k = 0; k < 3; k++) o1[k] /= m
      const o2 = [ax[1] * o1[2] - ax[2] * o1[1], ax[2] * o1[0] - ax[0] * o1[2], ax[0] * o1[1] - ax[1] * o1[0]]
      const env = Math.sin(Math.PI * u) * (1 + 2.5 * Math.min(1, Math.max(0, (u - 0.15) / 0.45))) * (u < 0.82 ? 1 : Math.max(0, 1 - (u - 0.82) / 0.18))
      const ph = p[11] * 40, w = 2 * amp * env
      for (let k = 0; k < 3; k++) q[k] += w * (Math.sin(u * 19 + ph) * o1[k] + Math.cos(u * 23 + ph * 1.3) * o2[k])
    })
    expect(loops.length).toBeGreaterThan(0)
  })
})

describe('the dash: a missile flying on past its target (owner, 2026-12-18, "the longer 16 block flight")', () => {
  const plan = (): { p: Float32Array; tf: number; p3: Vec3 } => {
    const p = new Float32Array(PATH_FLOATS)
    const p3: Vec3 = [0, 0, 20]
    const frame = frameOf([0, 0, 1])
    const tf = planFlight(p, 0, { p0: launcherAt([0, 0, 0], frame, 1, [0, 0, 0]), p3, frame, side: 1, launchS: 1, seed: 7 })
    return { p, tf, p3 }
  }

  it('a path ends at its target with no dash until one is set', () => {
    const { p, p3 } = plan()
    expect(PATH_FLOATS).toBe(28)
    expect([...impactOf(p, 0, [0, 0, 0])]).toEqual(p3)
    expect(p[23]).toBe(0)
  })

  it('a dash is flown at the speed the missile arrives with, never longer than DASH_MAX_S; none for no distance', () => {
    const { p, tf } = plan()
    const end = 3 * Math.hypot(p[12] - p[8], p[13] - p[9], p[14] - p[10]) * DEFAULT_TUNING.exponent / tf
    expect(dashTime(p, 0, 1)).toBeCloseTo(1 / end)
    expect(dashTime(p, 0, 0)).toBe(0)
    expect(dashTime(p, 0, 16)).toBeLessThanOrEqual(DASH_MAX_S)
    expect(DASH_MAX_S).toBeLessThanOrEqual(0.15)
    // The flight with its dash is never more than DASH_MAX_S longer than the curve.
    for (const d of [1, 3, 8, 16, 32]) expect(dashTime(p, 0, d)).toBeLessThanOrEqual(DASH_MAX_S)
  })

  it('setDash moves the impact to the dash\'s end and keeps the curve as it was', () => {
    const { p } = plan()
    const curve = [...p.subarray(0, 20)]
    setDash(p, 0, [0, -3, 30], 0.1)
    expect([...impactOf(p, 0, [0, 0, 0])]).toEqual([0, -3, 30])
    expect(p[23]).toBeCloseTo(0.1)
    expect([...p.subarray(0, 20)]).toEqual(curve)
  })
})

describe('each missile keeps its own whip and wobble growth (a profile switched while it flies never bends it)', () => {
  it('written with its path; reduced motion has no growth', () => {
    const p = new Float32Array(PATH_FLOATS)
    const frame = frameOf([0, 0, 1])
    const o = { p0: launcherAt([0, 0, 0], frame, 1, [0, 0, 0]), p3: [0, 0, 20] as Vec3, frame, side: 1 as const, launchS: 0, seed: 3 }
    planFlight(p, 0, { ...o, tuning: { ...DEFAULT_TUNING, exponent: 1.6, wobbleGrowth: 3 } })
    expect([p[24], p[25]]).toEqual([1.600000023841858, 3])
    planFlight(p, 0, { ...o, reduced: true, tuning: { ...DEFAULT_TUNING, exponent: 1, wobbleGrowth: 3 } })
    expect([p[24], p[25]]).toEqual([1, 0])
  })

  it('a narrow sweep flies nearly straight: its swing well under the default\'s 3-cell floor', () => {
    const p = new Float32Array(PATH_FLOATS)
    const frame = frameOf([0, 0, 1])
    const p0 = launcherAt([0, 0, 0], frame, 1, [0, 0, 0])
    const swing = (sweep: number): number => {
      let most = 0
      for (let seed = 1; seed < 40; seed++) {
        planFlight(p, 0, { p0, p3: [0, 0, 20], frame, side: 1, launchS: 0, seed, tuning: { ...DEFAULT_TUNING, sweep, lengthChaos: 0 } })
        most = Math.max(most, Math.hypot(p[4] - p0[0], p[5] - p0[1], p[6] - p0[2]))
      }
      return most
    }
    expect(swing(0.05)).toBeLessThan(1.1)
    expect(swing(0.3)).toBeGreaterThanOrEqual(5.9)
    expect(swing(0.6)).toBeGreaterThan(11)
  })
})
