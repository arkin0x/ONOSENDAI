/**
 * apsisVoice.test.ts - THE ROUND (apsisVoice.ts): how each layer answers the craft, the beat that quickens with speed
 * until it runs together, and that every sound has its file in public/audio/apsis with its credits there and its
 * line in NOTICE.md.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BRAKE_PAN, BRAKE_WOOSH, LIP_PAN, RUSH_FROM, SAG_DROP, brakeWoosh, type ChoirInput } from '../../undertow/undertowVoice'
import { APSIS_VOICE, APSIS_WOOSH, BEAT_DEPTH, BEAT_MERGE_FROM, BEAT_REST_HZ, BEAT_TOP_HZ, SWELL_LEAN, apsisMix, apsisSound, beatShape, beatSide } from '../apsisVoice'

const at = (o: Partial<ChoirInput>): ChoirInput => ({ speed: 0, top: 256, accel: 0, squeeze: 0, brakeL: 0, brakeR: 0, lip: 0, lipSide: 0, sag: 0, life: 1, ...o })
const mix = (o: Partial<ChoirInput>) => apsisMix(at(o))

describe('the beat', () => {
  it('is slow at rest, quicker with speed all the way, and a little quicker at once on ACCEL', () => {
    expect(mix({}).beat.hz).toBeCloseTo(BEAT_REST_HZ, 6)
    expect(mix({ speed: 256 }).beat.hz).toBeCloseTo(BEAT_TOP_HZ, 6)
    let last = 0
    for (let s = 0; s <= 256; s += 16) { const hz = mix({ speed: s }).beat.hz; expect(hz).toBeGreaterThan(last); last = hz }
    expect(mix({ speed: 128 }).beat.hz).toBeCloseTo(Math.sqrt(BEAT_REST_HZ * BEAT_TOP_HZ), 6)
    expect(mix({ accel: 1 }).beat.hz).toBeGreaterThan(mix({}).beat.hz * 1.2)
    expect(mix({ speed: 256, accel: 1 }).beat.hz).toBeCloseTo(BEAT_TOP_HZ, 6)
  })
  it('is deep up to 60% of the top speed, then shallower, and has run together at the top', () => {
    expect(mix({}).beat.depth).toBeCloseTo(BEAT_DEPTH, 6)
    expect(mix({ speed: 256 * BEAT_MERGE_FROM }).beat.depth).toBeCloseTo(BEAT_DEPTH, 6)
    const late = mix({ speed: 256 * 0.8 }).beat.depth
    expect(late).toBeLessThan(BEAT_DEPTH)
    expect(late).toBeGreaterThan(0)
    expect(mix({ speed: 256 }).beat.depth).toBe(0)
    expect(mix({ speed: 400 }).beat.depth).toBe(0)
  })
  it('slows on a landing, and is not there before the start has risen', () => {
    expect(mix({ speed: 128, sag: 1 }).beat.hz).toBeLessThan(mix({ speed: 128 }).beat.hz)
    expect(mix({ life: 0 }).beat.depth).toBe(0)
  })
  it('its curve is 0 between beats and 1 on the beat, with the swell over the middle on the beat', () => {
    expect(beatShape(0)).toBeCloseTo(0, 6)
    expect(beatShape(0.42)).toBeCloseTo(1, 6)
    expect(beatShape(1)).toBeCloseTo(0, 6)
    expect(beatShape(1.42)).toBeCloseTo(1, 6)
    expect(beatSide(0.42)).toBeCloseTo(0, 6)
    for (let p = 0; p <= 1; p += 0.01) { expect(beatShape(p)).toBeGreaterThanOrEqual(0); expect(beatShape(p)).toBeLessThanOrEqual(1); expect(Math.abs(beatSide(p))).toBeLessThanOrEqual(1) }
    expect(Number.isFinite(beatShape(NaN))).toBe(true)
    expect(Number.isFinite(beatSide(NaN))).toBe(true)
  })
  it('moves the swell, its rough air and (less) the thrust, and nothing else', () => {
    const L = APSIS_VOICE.loops
    expect(L.swell.beat).toBe(1)
    expect(L.rough.beat).toBe(1)
    expect(L.thrust.beat).toBeGreaterThan(0)
    expect(L.thrust.beat).toBeLessThan(1)
    for (const k of ['rush', 'brakeL', 'brakeR', 'scrape'] as const) expect(L[k].beat ?? 0).toBe(0)
  })
})

describe('the swell (the cushion)', () => {
  it('is always on and has no note to raise: its pitch only leans up', () => {
    const rest = mix({}).layers.swell, top = mix({ speed: 256 }).layers.swell
    expect(rest.gain).toBeGreaterThan(0.4)
    expect(rest.rate).toBeCloseTo(1, 6)
    expect(top.rate).toBeCloseTo(1 + SWELL_LEAN, 6)
    expect(top.rate).toBeLessThan(1.2)
    expect(top.cutoff!).toBeGreaterThan(rest.cutoff! * 4)
  })
  it('is louder, brighter and rougher squeezed; thinner light', () => {
    const even = mix({ speed: 128 }).layers, squeezed = mix({ speed: 128, squeeze: 1 }).layers, light = mix({ speed: 128, squeeze: -1 }).layers
    expect(squeezed.swell.gain).toBeGreaterThan(even.swell.gain * 1.3)
    expect(squeezed.swell.cutoff!).toBeGreaterThan(even.swell.cutoff!)
    expect(squeezed.rough.gain).toBeGreaterThan(even.rough.gain * 4)
    expect(light.swell.gain).toBeLessThan(even.swell.gain)
    expect(light.rough.gain).toBeLessThanOrEqual(even.rough.gain)
  })
  it('sags on a landing and comes up from 55% on the start, everything silent before it', () => {
    expect(mix({ sag: 1 }).layers.swell.rate).toBeCloseTo(1 - SAG_DROP, 6)
    const cold = mix({ life: 0, accel: 1, speed: 256, brakeL: 1, brakeR: 1, lip: 1, squeeze: 1 })
    expect(cold.layers.swell.rate).toBeCloseTo(0.55 * (1 + SWELL_LEAN), 6)
    for (const l of Object.values(cold.layers)) expect(l.gain).toBe(0)
  })
})

describe('the thrust follows ACCEL', () => {
  it('gain and brightness rise with ACCEL at any speed, and fall when it is let go', () => {
    for (const speed of [0, 128, 256]) {
      const off = mix({ speed }).layers.thrust, half = mix({ speed, accel: 0.5 }).layers.thrust, on = mix({ speed, accel: 1 }).layers.thrust
      expect(half.gain).toBeGreaterThan(off.gain)
      expect(on.gain).toBeGreaterThanOrEqual(half.gain)
      expect(half.cutoff!).toBeGreaterThan(off.cutoff! * 2)
      expect(on.cutoff!).toBeGreaterThan(half.cutoff!)
      expect(on.gain).toBeLessThanOrEqual(1)
    }
    expect(mix({}).layers.thrust.gain).toBeLessThan(0.1)
    expect(mix({ accel: 1 }).layers.thrust.gain).toBeGreaterThan(0.9)
    expect(APSIS_VOICE.loops.thrust.tau.gain).toBeLessThanOrEqual(0.05)
  })
})

describe('the rush, the airbrakes and the lip', () => {
  it('the rush is silent under 96 and full at the top speed', () => {
    for (const speed of [0, 50, RUSH_FROM]) expect(mix({ speed }).layers.rush.gain).toBe(0)
    expect(mix({ speed: 97 }).layers.rush.gain).toBeGreaterThan(0)
    expect(mix({ speed: 176 }).layers.rush.gain).toBeGreaterThan(0.3)
    expect(mix({ speed: 256 }).layers.rush.gain).toBeCloseTo(1, 6)
    expect(mix({ speed: 400 }).layers.rush.gain).toBeCloseTo(1, 6)
  })
  it('each panel is its own gain in its own ear; a panel out buffets with speed', () => {
    const left = mix({ speed: 256, brakeL: 1 }).layers
    expect(left.brakeL.gain).toBeCloseTo(1, 6)
    expect(left.brakeR.gain).toBe(0)
    const right = mix({ speed: 256, brakeR: 0.5 }).layers
    expect(right.brakeL.gain).toBe(0)
    expect(right.brakeR.gain).toBeGreaterThan(0.4)
    expect(mix({ speed: 0, brakeL: 1 }).layers.brakeL.gain).toBeLessThan(0.15)
    expect(APSIS_VOICE.loops.brakeL.pan).toBe(-BRAKE_PAN)
    expect(APSIS_VOICE.loops.brakeR.pan).toBe(BRAKE_PAN)
    expect(APSIS_VOICE.loops.brakeL.file).toBe(APSIS_VOICE.loops.brakeR.file)
    expect(APSIS_VOICE.loops.brakeR.offset).toBeGreaterThan(0)
  })
  it('the woosh is APSIS\'s own: it follows each panel (pitch, low-pass, level) through a low-pass of its own', () => {
    expect(APSIS_WOOSH).not.toEqual(BRAKE_WOOSH)
    expect(APSIS_WOOSH.cut.full).toBeLessThan(3000)
    let last = mix({ speed: 256, brakeL: 0 }).layers.brakeL
    expect(last.gain).toBe(0)
    for (let d = 0.1; d <= 1.0001; d += 0.1) {
      const w = mix({ speed: 256, brakeL: d }).layers.brakeL
      expect(w.gain).toBeGreaterThan(last.gain)
      expect(w.rate).toBeGreaterThan(last.rate)
      expect(w.cutoff!).toBeGreaterThan(last.cutoff!)
      last = w
    }
    expect(mix({ speed: 256, brakeL: 1 }).layers.brakeL).toEqual(brakeWoosh(1, 1, APSIS_WOOSH))
    for (const k of ['brakeL', 'brakeR'] as const) {
      expect(APSIS_VOICE.loops[k].lowpass).toEqual([APSIS_WOOSH.q])
      expect(APSIS_VOICE.loops[k].file).toContain('brake-woosh-loop.mp3')
    }
    expect(APSIS_VOICE.shots.brakeOpen.file).toContain('brake-chunk.mp3')
  })
  it('the lip scrapes on its side', () => {
    expect(mix({ speed: 200 }).layers.scrape.gain).toBe(0)
    const l = mix({ speed: 200, lip: 1, lipSide: -1 }).layers.scrape, r = mix({ speed: 200, lip: 0.5, lipSide: 1 }).layers.scrape
    expect(l.pan).toBe(-LIP_PAN)
    expect(r.pan).toBe(LIP_PAN)
    expect(l.gain).toBeGreaterThan(r.gain)
    expect(APSIS_VOICE.loops.scrape.pan).toBe('live')
  })
  it('nothing is ever not a number', () => {
    const m = apsisMix({ speed: NaN, top: 0, accel: NaN, squeeze: NaN, brakeL: NaN, brakeR: Infinity, lip: NaN, lipSide: NaN, sag: NaN, life: NaN })
    for (const l of Object.values(m.layers)) for (const v of Object.values(l)) expect(Number.isFinite(v)).toBe(true)
    expect(Number.isFinite(m.beat.hz)).toBe(true)
    expect(Number.isFinite(m.beat.depth)).toBe(true)
  })
})

describe('the numbers the demo is rendered with (hover-entrants-build/sound/scripts/demo.py prints the same)', () => {
  it('half speed under full ACCEL with the cushion half squeezed', () => {
    const m = mix({ speed: 128, accel: 1, squeeze: 0.5 })
    expect(m.beat.hz).toBeCloseTo(3.521807, 5)
    expect(m.beat.depth).toBeCloseTo(0.82, 6)
    expect(m.layers.swell.rate).toBeCloseTo(1.06, 6)
    expect(m.layers.swell.gain).toBeCloseTo(0.9, 6)
    expect(m.layers.swell.cutoff!).toBeCloseTo(4292.85748, 3)
    expect(m.layers.rough.gain).toBeCloseTo(0.58394, 5)
    expect(m.layers.thrust.gain).toBeCloseTo(1, 6)
    expect(m.layers.rush.gain).toBeCloseTo(0.105061, 5)
  })
})

describe('with no audio (a test, a server)', () => {
  it('every call is silent and harmless', () => {
    const state = { speed: 100, topSpeed: 256 } as never
    expect(() => { apsisSound.enter(state); apsisSound.update(state); apsisSound.exit(); apsisSound.dispose() }).not.toThrow()
    expect(apsisSound.nodeCount()).toBe(0)
    expect(apsisSound.meter()).toBe(0)
  })
})

describe('the files', () => {
  const credits = readFileSync('public/audio/apsis/CREDITS.md', 'utf8')
  const notice = readFileSync('NOTICE.md', 'utf8')
  it('every loop and one-shot is its own file in its own folder, credited, and the folder is in NOTICE.md', () => {
    const files = [...new Set([...Object.values(APSIS_VOICE.loops), ...Object.values(APSIS_VOICE.shots)].map((s) => s.file))]
    expect(files).toHaveLength(10)
    let bytes = 0
    for (const f of files) {
      expect(f.startsWith('/audio/apsis/')).toBe(true)
      expect(existsSync(`public${f}`)).toBe(true)
      bytes += statSync(`public${f}`).size
      expect(credits).toContain(f.split('/').pop()!)
    }
    expect(bytes).toBeLessThan(1_500_000)
    expect(notice).toContain('`public/audio/apsis/`')
    expect(notice).toContain('public/audio/apsis/CREDITS.md')
    // Every recording in the table of sources is one a file is said to be made from.
    const ids = [...credits.matchAll(/^\| (\d+) \|/gm)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(8)
    const made = credits.slice(0, credits.indexOf('## Creative Commons 0'))
    for (const id of ids) expect(made).toContain(id)
    expect(credits).not.toMatch(/mixkit\.co/)
    expect(credits).not.toContain('\u2014')
  })
  it('each loop turns inside its file', () => {
    for (const l of Object.values(APSIS_VOICE.loops)) { expect(l.loopStart).toBeGreaterThan(0); expect(l.loopEnd).toBeGreaterThan(l.loopStart) }
  })
})
