/**
 * nocturneVoice.test.ts - THE SECTION (nocturneVoice.ts): one low held note, a second a fifth above joining at half
 * speed, the two closing to a unison at the top; how each layer answers the craft; and that every sound has its file
 * in public/audio/nocturne with its credits there and its line in NOTICE.md.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BRAKE_PAN, BRAKE_WOOSH, LIP_PAN, RUSH_FROM, SAG_DROP, brakeWoosh, type ChoirInput } from '../../undertow/undertowVoice'
import { FIFTH, FIFTH_FILE_OVER_BASS, FIFTH_FROM, FIFTH_IN_OVER, NOCTURNE_VOICE, NOCTURNE_WOOSH, nocturneMix, nocturneNotes, nocturneSound } from '../nocturneVoice'

const at = (o: Partial<ChoirInput>): ChoirInput => ({ speed: 0, top: 256, accel: 0, squeeze: 0, brakeL: 0, brakeR: 0, lip: 0, lipSide: 0, sag: 0, life: 1, ...o })
const mix = (o: Partial<ChoirInput>) => nocturneMix(at(o)).layers
/** The second note over the bass as it is heard: the two files' pitches and the two players' rates. */
const interval = (o: Partial<ChoirInput>): number => { const m = mix(o); return (m.fifth.rate * FIFTH_FILE_OVER_BASS) / m.bass.rate }

describe('the two notes', () => {
  it('the bass is always on and rises a fifth from rest to the top speed', () => {
    const rest = mix({}).bass, top = mix({ speed: 256 }).bass
    expect(rest.gain).toBeGreaterThan(0.4)
    expect(rest.rate).toBeCloseTo(1, 6)
    expect(top.rate / rest.rate).toBeCloseTo(FIFTH, 6)
    let last = 0
    for (let s = 0; s <= 256; s += 16) { const r = mix({ speed: s }).bass.rate; expect(r).toBeGreaterThan(last); last = r }
  })
  it('the second note is silent under half speed and joins there, a fifth above', () => {
    for (const speed of [0, 64, 127, 128]) expect(mix({ speed }).fifth.gain).toBe(0)
    expect(FIFTH_FROM).toBe(0.5)
    expect(mix({ speed: 132 }).fifth.gain).toBeGreaterThan(0)
    expect(mix({ speed: 256 * (FIFTH_FROM + FIFTH_IN_OVER) }).fifth.gain).toBeGreaterThan(0.5)
    expect(interval({ speed: 128 })).toBeCloseTo(FIFTH, 6)
    for (const speed of [0, 60, 128]) expect(interval({ speed })).toBeCloseTo(FIFTH, 6)
  })
  it('the two close to a unison at the top speed: the bass still rising, the second note falling to meet it', () => {
    let last = FIFTH + 1e-9, lastFifth = Infinity
    for (let s = 128; s <= 256; s += 8) {
      const i = interval({ speed: s }), n = nocturneNotes(s / 256)
      expect(i).toBeLessThanOrEqual(last); last = i
      expect(n.fifth).toBeLessThanOrEqual(lastFifth); lastFifth = n.fifth
      expect(n.fifth).toBeGreaterThanOrEqual(n.bass - 1e-9)
    }
    expect(interval({ speed: 192 })).toBeCloseTo(Math.sqrt(FIFTH), 6)
    expect(interval({ speed: 256 })).toBeCloseTo(1, 6)
    expect(interval({ speed: 400 })).toBeCloseTo(1, 6)
    expect(nocturneNotes(1)).toEqual({ bass: FIFTH, fifth: FIFTH })
    // At the unison the second file plays as recorded: it is the note the bass has risen to.
    expect(mix({ speed: 256 }).fifth.rate).toBeCloseTo(1, 6)
    expect(NOCTURNE_VOICE.loops.fifth.file).not.toBe(NOCTURNE_VOICE.loops.bass.file)
  })
  it('a landing sags both together and the start brings both up from 55%, the interval kept', () => {
    expect(mix({ sag: 1 }).bass.rate).toBeCloseTo(1 - SAG_DROP, 6)
    expect(interval({ speed: 200, sag: 1 })).toBeCloseTo(interval({ speed: 200 }), 6)
    const cold = mix({ life: 0, accel: 1, speed: 256, brakeL: 1, brakeR: 1, lip: 1, squeeze: 1 })
    expect(cold.bass.rate).toBeCloseTo(0.55 * FIFTH, 6)
    for (const l of Object.values(cold)) expect(l.gain).toBe(0)
  })
  it('are louder and brighter squeezed; thinner light', () => {
    const even = mix({ speed: 200 }), squeezed = mix({ speed: 200, squeeze: 1 }), light = mix({ speed: 200, squeeze: -1 })
    expect(squeezed.bass.gain).toBeGreaterThan(even.bass.gain * 1.3)
    expect(squeezed.fifth.gain).toBeGreaterThan(even.fifth.gain * 1.3)
    expect(squeezed.bass.cutoff!).toBeGreaterThan(even.bass.cutoff!)
    expect(light.bass.gain).toBeLessThan(even.bass.gain)
  })
})

describe('ACCEL is answered at once', () => {
  it('the thrust: gain and brightness rise with ACCEL at any speed, and fall when it is let go', () => {
    for (const speed of [0, 128, 256]) {
      const off = mix({ speed }).thrust, half = mix({ speed, accel: 0.5 }).thrust, on = mix({ speed, accel: 1 }).thrust
      expect(half.gain).toBeGreaterThan(off.gain)
      expect(on.gain).toBeGreaterThanOrEqual(half.gain)
      expect(half.cutoff!).toBeGreaterThan(off.cutoff! * 2)
      expect(on.cutoff!).toBeGreaterThan(half.cutoff!)
      expect(on.gain).toBeLessThanOrEqual(1)
    }
    expect(mix({}).thrust.gain).toBeLessThan(0.1)
    expect(mix({ accel: 1 }).thrust.gain).toBeGreaterThan(0.9)
    expect(NOCTURNE_VOICE.loops.thrust.tau.gain).toBeLessThanOrEqual(0.05)
  })
  it('the tremolo digs in with ACCEL and with a squeezed cushion, at the bass\'s pitch', () => {
    for (const speed of [0, 128, 256]) {
      const off = mix({ speed }), on = mix({ speed, accel: 1 }), squeezed = mix({ speed, squeeze: 1 })
      expect(on.tremolo.gain).toBeGreaterThan(off.tremolo.gain + 0.25)
      expect(squeezed.tremolo.gain).toBeGreaterThan(on.tremolo.gain)
      expect(on.tremolo.rate).toBeCloseTo(on.bass.rate, 9)
      expect(on.bass.cutoff!).toBeGreaterThanOrEqual(off.bass.cutoff!)
    }
    expect(mix({}).tremolo.gain).toBeLessThan(0.05)
    expect(mix({ speed: 256, accel: 1, squeeze: 1 }).tremolo.gain).toBeLessThanOrEqual(1)
    expect(NOCTURNE_VOICE.loops.tremolo.tau.gain).toBeLessThanOrEqual(0.05)
  })
})

describe('the rush, the airbrakes and the lip', () => {
  it('the rush is silent under 96 and full at the top speed', () => {
    for (const speed of [0, 50, RUSH_FROM]) expect(mix({ speed }).rush.gain).toBe(0)
    expect(mix({ speed: 97 }).rush.gain).toBeGreaterThan(0)
    expect(mix({ speed: 176 }).rush.gain).toBeGreaterThan(0.3)
    expect(mix({ speed: 256 }).rush.gain).toBeCloseTo(1, 6)
    expect(mix({ speed: 400 }).rush.gain).toBeCloseTo(1, 6)
  })
  it('each panel is its own gain in its own ear; a panel out buffets with speed', () => {
    const left = mix({ speed: 256, brakeL: 1 })
    expect(left.brakeL.gain).toBeCloseTo(1, 6)
    expect(left.brakeR.gain).toBe(0)
    const right = mix({ speed: 256, brakeR: 0.5 })
    expect(right.brakeL.gain).toBe(0)
    expect(right.brakeR.gain).toBeGreaterThan(0.4)
    expect(mix({ speed: 0, brakeL: 1 }).brakeL.gain).toBeLessThan(0.15)
    expect(NOCTURNE_VOICE.loops.brakeL.pan).toBe(-BRAKE_PAN)
    expect(NOCTURNE_VOICE.loops.brakeR.pan).toBe(BRAKE_PAN)
    expect(NOCTURNE_VOICE.loops.brakeL.file).toBe(NOCTURNE_VOICE.loops.brakeR.file)
    expect(NOCTURNE_VOICE.loops.brakeR.offset).toBeGreaterThan(0)
  })
  it('the woosh is NOCTURNE\'s own: it follows each panel (pitch, low-pass, level) through a low-pass of its own', () => {
    expect(NOCTURNE_WOOSH).not.toEqual(BRAKE_WOOSH)
    expect(NOCTURNE_WOOSH.cut.full).toBeLessThan(3000)
    let last = mix({ speed: 256, brakeR: 0 }).brakeR
    expect(last.gain).toBe(0)
    for (let d = 0.1; d <= 1.0001; d += 0.1) {
      const w = mix({ speed: 256, brakeR: d }).brakeR
      expect(w.gain).toBeGreaterThan(last.gain)
      expect(w.rate).toBeGreaterThan(last.rate)
      expect(w.cutoff!).toBeGreaterThan(last.cutoff!)
      last = w
    }
    expect(mix({ speed: 256, brakeR: 1 }).brakeR).toEqual(brakeWoosh(1, 1, NOCTURNE_WOOSH))
    for (const k of ['brakeL', 'brakeR'] as const) {
      expect(NOCTURNE_VOICE.loops[k].lowpass).toEqual([NOCTURNE_WOOSH.q])
      expect(NOCTURNE_VOICE.loops[k].file).toContain('brake-woosh-loop.mp3')
    }
    expect(NOCTURNE_VOICE.shots.brakeOpen.file).toContain('brake-chunk.mp3')
  })
  it('the lip scrapes on its side', () => {
    expect(mix({ speed: 200 }).scrape.gain).toBe(0)
    const l = mix({ speed: 200, lip: 1, lipSide: -1 }).scrape, r = mix({ speed: 200, lip: 0.5, lipSide: 1 }).scrape
    expect(l.pan).toBe(-LIP_PAN)
    expect(r.pan).toBe(LIP_PAN)
    expect(l.gain).toBeGreaterThan(r.gain)
    expect(NOCTURNE_VOICE.loops.scrape.pan).toBe('live')
  })
  it('nothing is ever not a number, and nothing beats (that is APSIS)', () => {
    const m = nocturneMix({ speed: NaN, top: 0, accel: NaN, squeeze: NaN, brakeL: NaN, brakeR: Infinity, lip: NaN, lipSide: NaN, sag: NaN, life: NaN })
    for (const l of Object.values(m.layers)) for (const v of Object.values(l)) expect(Number.isFinite(v)).toBe(true)
    expect(m.beat).toBeUndefined()
    expect(NOCTURNE_VOICE.beat).toBeUndefined()
    const n = nocturneNotes(NaN)
    expect(Number.isFinite(n.bass) && Number.isFinite(n.fifth)).toBe(true)
  })
})

describe('the numbers the demo is rendered with (hover-entrants-build/sound/scripts/demo.py prints the same)', () => {
  it('three quarters of the top speed under full ACCEL with the cushion half squeezed', () => {
    const m = mix({ speed: 192, accel: 1, squeeze: 0.5 })
    expect(m.bass.rate).toBeCloseTo(DEMO.bassRate, 5)
    expect(m.bass.gain).toBeCloseTo(DEMO.bassGain, 5)
    expect(m.bass.cutoff!).toBeCloseTo(DEMO.cutoff, 2)
    expect(m.fifth.rate).toBeCloseTo(DEMO.fifthRate, 5)
    expect(m.fifth.gain).toBeCloseTo(DEMO.fifthGain, 5)
    expect(m.tremolo.gain).toBeCloseTo(DEMO.tremoloGain, 5)
    expect(m.thrust.gain).toBeCloseTo(DEMO.thrustGain, 5)
    expect(m.rush.gain).toBeCloseTo(DEMO.rushGain, 5)
  })
})
const DEMO = { bassRate: 1.355403, bassGain: 0.91875, cutoff: 6173.494207, fifthRate: 1.106682, fifthGain: 0.8125, tremoloGain: 0.869479, thrustGain: 1, rushGain: 0.489116 }

describe('with no audio (a test, a server)', () => {
  it('every call is silent and harmless', () => {
    const state = { speed: 100, topSpeed: 256 } as never
    expect(() => { nocturneSound.enter(state); nocturneSound.update(state); nocturneSound.exit(); nocturneSound.dispose() }).not.toThrow()
    expect(nocturneSound.nodeCount()).toBe(0)
    expect(nocturneSound.meter()).toBe(0)
  })
})

describe('the files', () => {
  const credits = readFileSync('public/audio/nocturne/CREDITS.md', 'utf8')
  const notice = readFileSync('NOTICE.md', 'utf8')
  it('every loop and one-shot is its own file in its own folder, credited, and the folder is in NOTICE.md', () => {
    const files = [...new Set([...Object.values(NOCTURNE_VOICE.loops), ...Object.values(NOCTURNE_VOICE.shots)].map((s) => s.file))]
    expect(files).toHaveLength(11)
    let bytes = 0
    for (const f of files) {
      expect(f.startsWith('/audio/nocturne/')).toBe(true)
      expect(existsSync(`public${f}`)).toBe(true)
      bytes += statSync(`public${f}`).size
      expect(credits).toContain(f.split('/').pop()!)
    }
    expect(bytes).toBeLessThan(1_700_000)
    expect(notice).toContain('`public/audio/nocturne/`')
    expect(notice).toContain('public/audio/nocturne/CREDITS.md')
    // Every recording in the table of sources is one a file is said to be made from.
    const ids = [...credits.matchAll(/^\| (\d+) \|/gm)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(8)
    const made = credits.slice(0, credits.indexOf('## Creative Commons 0'))
    for (const id of ids) expect(made).toContain(id)
    expect(credits).not.toMatch(/mixkit\.co/)
    expect(credits).not.toContain('\u2014')
  })
  it('each loop turns inside its file', () => {
    for (const l of Object.values(NOCTURNE_VOICE.loops)) { expect(l.loopStart).toBeGreaterThan(0); expect(l.loopEnd).toBeGreaterThan(l.loopStart) }
  })
})
