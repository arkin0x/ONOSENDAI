/**
 * floatAccel.test.ts - APSIS's FLOAT HEIGHT costs acceleration, never top speed (owner, 2027-01-02: "I don't think the
 * APSIS speedometer reflects the speed cap. Maybe instead of a speed cap though, high float should reduce
 * acceleration"): all of it low, 60% at the highest, by the square of the height; 256 reached at every height, and
 * held there (the technique's after-step costs nothing on the flat at any height). Plain numbers.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { heightAccel, hoverAfter, hoverExtra, techniqueReset } from '../technique'
import { hoverTuneOf, setHoverTuneForTest } from '../profile'
import { padAsk } from '../../undertow/pad'
import { restTo } from './lapSim'

const APSIS = () => hoverTuneOf('apsis')!

afterEach(() => setHoverTuneForTest(null))

describe('FLOAT HEIGHT and acceleration', () => {
  it('all of it at the lowest, a clear loss at the highest, smooth between, little lost low', () => {
    const t = APSIS()
    expect(heightAccel(0, t)).toBe(1)
    expect(heightAccel(1, t)).toBeCloseTo(0.6)
    expect(heightAccel(0.25, t)).toBeGreaterThan(0.97)
    let was = 1
    for (let x = 0; x <= 1.0001; x += 0.05) { const a = heightAccel(x, t); expect(a).toBeLessThanOrEqual(was + 1e-12); expect(was - a).toBeLessThan(0.05); was = a }
    // The others have no FLOAT HEIGHT: all of it always.
    expect(heightAccel(1, hoverTuneOf('undertow')!)).toBe(1)
    expect(heightAccel(1, hoverTuneOf('nocturne')!)).toBe(1)
  })
  it('the climb asked goes at that share of CLIMB\'s rate; the top is the same', () => {
    setHoverTuneForTest(APSIS())
    const climb = (share: number) => (padAsk(100, 1, 0.1, 100, 256, share) - 100) / 0.1
    expect(climb(0.6)).toBeCloseTo(climb(1) * 0.6)
    let a: number | null = 0
    for (let i = 0; i < 2000; i++) a = padAsk(a, 1, 0.05, a!, 256, 0.6)
    expect(a).toBe(256)
  })
  it('rest to 256 at every height, slower the higher: about 3.7 s low, 3.9 at its start, 6.1 high', () => {
    const low = restTo(0), start = restTo(APSIS().height!.start), high = restTo(1)
    expect(low).toBeLessThan(start)
    expect(start).toBeLessThan(high)
    expect(high).toBeLessThan(7)
    expect(high / low).toBeGreaterThan(1.5)
  })
  it('no top speed by height: flat out on the flat, the after-step keeps all of 256 at the highest', () => {
    const t = APSIS()
    setHoverTuneForTest(t)
    techniqueReset(t)
    hoverExtra.height = 1
    const r = { mode: 'road', v: 256, up: [0, 1, 0], fwd: [0, 0, -1], psi: 0 }
    for (let i = 0; i < 120; i++) expect(hoverAfter(1 / 60, r).keep).toBe(1)
  })
})
