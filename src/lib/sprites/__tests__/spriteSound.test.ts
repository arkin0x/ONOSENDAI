/**
 * spriteSound.test.ts - every sprite kind's own sound, heard coming (owner, 2026-12-25 and 2027-01-01;
 * lib/sprites/spriteSound.ts, spriteLoops.ts, spriteSoundBank.ts). Silent from HEAR_GIBSONS out, clearly heard through
 * most of its radius and rising toward you; a moving one heard LEAD_S before it reaches you; every kind its own
 * recorded loop, fetched the first time it comes near and looped at its loop points; the loudest MAX_VOICES only, the
 * rest stopped; one gone trails off;
 * MUTE ALL, the Sound effects switch and a hidden page keep it quiet. The audio context is a recording fake; nothing
 * plays and nothing is fetched.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const audio = vi.hoisted(() => ({ ctx: null as unknown }))
vi.mock('../../audioContext', () => ({ audioContext: () => audio.ctx, wantSound: () => undefined }))
vi.mock('../../audioWake', () => ({ wakeAudio: () => undefined, whenRunning: () => true, SFX_LATE_MS: 400 }))

import { CLEAR_SHARE, FALL_DB, HEAR_GIBSONS, HEAR_MAX, KEEP_SHARE, KIND_IDS, LEAD_S, MAX_VOICES, SIZE_SHARE, SOUND_OF, hearGain, hearRadius, pickVoices, type HeardSprite } from '../spriteSound'
import { GYRE_PAN_HZ, LOOP_GAIN, MASTER_PEAK, RATE_SPREAD, RETRY_MAX_MS, RETRY_MS, SPRITE_LOOPS, SPRITE_PEAK, SpriteLoopFiles, spriteLoopUrl, startShareOf, varyOf } from '../spriteLoops'
import { FADE_S, installSpriteSoundGates, PAN_SHARE, SpriteSoundBank, STALE_MS, TAIL_S, TOGETHER_MOST, WAKE_MS, WATCH_MS } from '../spriteSoundBank'
import { useSoundMutes } from '../../../store/useSoundMutes'
import { forgetSfxSwitch, setSfxOn } from '../../../store/sfxSwitch'
import { setBroadcastForTest } from '../../tv/broadcast'
import { setTvOn } from '../../../store/tvOn'

interface Src { kind: string; type?: string; freqs: number[]; started: boolean; stopAt?: number; looped?: boolean; rate: number[]; loopStart?: number; loopEnd?: number; offset?: number; buffer?: unknown }
interface Flt { type: string; freqs: number[]; q: number[] }

/** A fake audio context recording every source (started, stopped), filter and gain, enough for every voice. */
function fakeContext(state: 'running' | 'suspended' = 'running') {
  const sources: Src[] = []
  const filters: Flt[] = []
  const gains: { values: number[]; targets: number[]; constants: number[]; disconnected: boolean }[] = []
  const pans: { values: number[]; targets: number[] }[] = []
  const destination = { name: 'destination' }
  const param = (rec?: number[], targets?: number[], constants?: number[]) => ({
    value: 0,
    setValueAtTime: (v: number) => { rec?.push(v) },
    exponentialRampToValueAtTime: (v: number) => { rec?.push(v) },
    linearRampToValueAtTime: (v: number) => { rec?.push(v) },
    setTargetAtTime: (v: number, _at: number, tc: number) => { targets?.push(v); constants?.push(tc) },
  })
  // Keeps the extra's setters (a spread would turn them into plain values).
  const node = <T extends object>(extra: T) => {
    const o = extra as T & { connect?: (to: unknown) => unknown; disconnect?: () => void }
    o.connect ??= (to: unknown) => to
    o.disconnect ??= () => undefined
    return o as T & { connect: (to: unknown) => unknown; disconnect: () => void }
  }
  const source = (kind: string) => {
    const s: Src = { kind, freqs: [], started: false, rate: [] }
    sources.push(s)
    return s
  }
  const ctx = {
    state,
    currentTime: 10,
    sampleRate: 8000,
    destination,
    resume: async () => { ctx.state = 'running' },
    createGain: () => {
      const g = { values: [] as number[], targets: [] as number[], constants: [] as number[], disconnected: false }
      gains.push(g)
      return node({ gain: param(g.values, g.targets, g.constants), disconnect: () => { g.disconnected = true } })
    },
    createStereoPanner: () => {
      const p = { values: [] as number[], targets: [] as number[] }
      pans.push(p)
      return node({ pan: param(p.values, p.targets) })
    },
    createBiquadFilter: () => {
      const f: Flt = { type: '', freqs: [], q: [] }
      filters.push(f)
      return node({ set type(t: string) { f.type = t }, frequency: param(f.freqs), Q: param(f.q) })
    },
    createOscillator: () => {
      const s = source('osc')
      return node({
        set type(t: string) { s.type = t },
        frequency: param(s.freqs),
        detune: param(),
        setPeriodicWave: () => { s.type = 'custom' },
        start: () => { s.started = true },
        stop: (t: number) => { s.stopAt = t },
      })
    },
    createBufferSource: () => {
      const s = source('buffer')
      return node({
        set buffer(b: unknown) { s.buffer = b },
        set loop(l: boolean) { s.looped = l },
        set loopStart(t: number) { s.loopStart = t },
        set loopEnd(t: number) { s.loopEnd = t },
        playbackRate: param(s.rate),
        start: (_when: number, offset?: number) => { s.started = true; s.offset = offset },
        stop: (t: number) => { s.stopAt = t },
      })
    },
    createBuffer: (_c: number, n: number) => { const d = new Float32Array(n); return { getChannelData: () => d } },
    createPeriodicWave: () => ({}),
  }
  /** Sources started and not stopped by `t`. */
  const sounding = (t: number) => sources.filter((s) => s.started && (s.stopAt === undefined || s.stopAt > t)).length
  return { ctx, sources, filters, gains, pans, sounding }
}

let fake: ReturnType<typeof fakeContext>
const allowedNow = { v: true }
const later: (() => void)[] = []
const clock = { ms: 0 }
/** A decoded file as the fake decoder gives it: long enough for every loop. */
const BUFFER = { duration: 14.6 } as unknown as AudioBuffer
/** Files that are all here already, and which sounds were asked for. */
const ready = { asked: [] as string[], get(_ac: BaseAudioContext, sound: string) { this.asked.push(sound); return BUFFER } }
const bank = (): SpriteSoundBank => new SpriteSoundBank({ allowed: () => allowedNow.v, later: (f) => { later.push(f) }, clock: () => clock.ms, files: ready })
/** A bank on the real gates with the files all here. */
const gated = (): SpriteSoundBank => new SpriteSoundBank({ later: () => undefined, files: ready })
const near = (id: string, kindId: string, d: number, pan = 0): HeardSprite => ({ id, kindId, d, pan })
/** Just out of a small, slow sprite's range. */
const OUT = HEAR_GIBSONS + 4
/** Kinds for a crowd: none of the Gyre (its circling adds a gain and a source), Seraph, Knot, Fold or Lattice the tests single out. */
const CROWD_KINDS = ['wire-jelly', 'glyph-moth', 'shard-school', 'eel-of-light', 'branch', 'lights', 'lamp-grid', 'dart', 'ray', 'paper-crane', 'corona', 'tessel']
/** `n` sprites of the crowd's kinds, ids c0, c1, ..., at `from` gibsons and each `step` further. */
const crowd = (n: number, from = 1, step = 0.1): HeardSprite[] => Array.from({ length: n }, (_, i) => near(`c${i}`, CROWD_KINDS[i], from + step * i))
/** Clearly heard: at least this share of its level touching it (9 dB under; at LOOP_GAIN about -42 LUFS, over what touching one was before 2027-01-01). */
const AUDIBLE = 0.35

beforeEach(() => {
  fake = fakeContext()
  audio.ctx = fake.ctx
  allowedNow.v = true
  later.length = 0
  ready.asked.length = 0
  setBroadcastForTest(false)
  setTvOn(false)
  useSoundMutes.setState({ master: false })
  forgetSfxSwitch()
})

afterEach(() => {
  setBroadcastForTest(null)
  setTvOn(false)
  useSoundMutes.setState({ master: false })
})

describe('how loud, by how near', () => {
  it('silent at HEAR_GIBSONS (48) and beyond', () => {
    expect(HEAR_GIBSONS).toBe(48)
    for (const d of [48, 48.0001, 50, 500, Infinity, NaN]) expect(hearGain(d)).toBe(0)
  })

  it('rises smoothly toward you, to all of it touching: always rising, never a step', () => {
    for (const r of [HEAR_GIBSONS, 64, 100, HEAR_MAX]) {
      let last = 0
      for (let d = r - 0.05; d >= 0; d -= 0.05) {
        const g = hearGain(d, r)
        expect(g, `${r}: ${d.toFixed(2)}`).toBeGreaterThan(last)
        // No step: over a twentieth of a gibson it moves by under half a percent of its level touching.
        expect(g - last, `${r}: ${d.toFixed(2)}`).toBeLessThan(0.005)
        last = g
      }
    }
    expect(hearGain(0)).toBe(1)
    expect(hearGain(-1)).toBe(1)
    // No pop at the edge: just inside it, next to nothing; never more than touching.
    expect(hearGain(HEAR_GIBSONS - 0.1)).toBeLessThan(0.001)
    for (let d = 0; d < HEAR_GIBSONS; d += 0.05) expect(hearGain(d)).toBeLessThanOrEqual(1)
  })

  it('clearly heard through most of its radius: at least half its level to CLEAR_SHARE of it, a gentle FALL_DB slope', () => {
    expect(CLEAR_SHARE).toBe(0.75)
    expect(FALL_DB).toBe(8)
    for (const r of [HEAR_GIBSONS, 64, 100, HEAR_MAX]) {
      for (let s = 0; s <= CLEAR_SHARE; s += 0.01) expect(hearGain(s * r, r)).toBeGreaterThanOrEqual(0.5 - 1e-9)
      // Half way out, 4 dB down; then the fade.
      expect(20 * Math.log10(hearGain(r / 2, r))).toBeCloseTo(-FALL_DB / 2, 6)
      expect(hearGain(0.9 * r, r)).toBeLessThan(0.2)
    }
  })

  it('a slow sprite is clearly heard at 32 gibsons, a fast one at 64, and neither past its edge', () => {
    // A resident drifting (body 0.5, 1 gibson a second).
    const slow = hearRadius(0.5, 1)
    expect(slow).toBeCloseTo(48.25, 9)
    expect(hearGain(32, slow)).toBeGreaterThan(AUDIBLE)
    expect(hearGain(36, slow)).toBeGreaterThan(0.5 - 1e-3)
    expect(hearGain(slow, slow)).toBe(0)
    expect(hearGain(slow + 0.01, slow)).toBe(0)
    // A class 15 traveller in an ordinary glide (27 gibsons a second), and one just fast enough (21.5).
    for (const speed of [21.5, 27]) {
      const fast = hearRadius(0.5, speed)
      expect(hearGain(64, fast), `${speed} g/s`).toBeGreaterThan(AUDIBLE)
      expect(hearGain(fast, fast)).toBe(0)
      expect(hearGain(fast + 0.01, fast)).toBe(0)
    }
  })

  it('plainly heard beside it, never loud: every loop peaks at SPRITE_PEAK at most, about the hammer\'s clang, at one level for all', () => {
    expect(LOOP_GAIN).toBe(0.35)
    // The hammer's clang peaks at about 0.216 (0.3 of files near -3 dBFS, lib/sfxFiles.ts).
    expect(SPRITE_PEAK).toBeLessThanOrEqual(0.22)
    // MASTER_PEAK is the true loudest instant of any file (measured on the decoded files; there is no MP3 decoder in
    // the test, so the measured peaks are in SPRITE_LOOPS): the Seraph's fire.
    const peaks = Object.values(SPRITE_LOOPS).map((l) => l.peak)
    for (const pk of peaks) { expect(pk).toBeGreaterThan(0.2); expect(pk).toBeLessThanOrEqual(MASTER_PEAK) }
    expect(Math.max(...peaks)).toBe(SPRITE_LOOPS.fire.peak)
    expect(MASTER_PEAK - Math.max(...peaks)).toBeLessThan(0.01)
    expect(LOOP_GAIN * MASTER_PEAK).toBeLessThanOrEqual(SPRITE_PEAK)
    // Those that crackle or fizz peak above the held hums of the same loudness.
    for (const sound of ['fire', 'ember', 'fizz', 'glass', 'paper', 'flutter']) expect(SPRITE_LOOPS[sound].peak, sound).toBeGreaterThan(0.4)
  })
})

describe('a bigger or faster sprite is heard from further', () => {
  it('a small, slow sprite: HEAR_GIBSONS, never less', () => {
    expect(hearRadius(0, 0)).toBe(HEAR_GIBSONS)
    expect(hearRadius(-3, -2)).toBe(HEAR_GIBSONS)
    expect(hearRadius(NaN, 0)).toBe(HEAR_GIBSONS)
    // A resident (body 0.3 to 1.5 gibsons, all but still): barely past 48.
    expect(hearRadius(1, 0.01)).toBeLessThan(49)
  })

  it('grows with its size, and with its speed: the further of the two', () => {
    expect(hearRadius(10, 0)).toBeCloseTo(HEAR_GIBSONS + SIZE_SHARE * 10, 9)
    expect(hearRadius(0, 16)).toBeCloseTo(LEAD_S * 16, 9)
    // Slow and big: the size rule. Fast and small: the speed's.
    expect(hearRadius(20, 2)).toBeCloseTo(HEAR_GIBSONS + SIZE_SHARE * 20, 9)
    expect(hearRadius(2, 20)).toBeCloseTo(LEAD_S * 20, 9)
    expect(hearRadius(4, 30)).toBeGreaterThanOrEqual(hearRadius(4, 1))
    expect(hearRadius(8, 1)).toBeGreaterThan(hearRadius(2, 1))
    // Slower than HEAR_GIBSONS / LEAD_S (12 gibsons a second): no further than a still one.
    expect(hearRadius(0, 12)).toBe(HEAR_GIBSONS)
  })

  it('a moving one is heard LEAD_S (4 s) before it reaches you, up to HEAR_MAX (192) gibsons', () => {
    expect(LEAD_S).toBe(4)
    expect(HEAR_MAX).toBe(192)
    for (const speed of [13, 16, 27, 47.9]) expect(hearRadius(0, speed) / speed).toBeCloseTo(LEAD_S, 9)
  })

  it('at each kind\'s top speed it is heard for the whole of the last LEAD_S, clearly for the last 3 s, within the cap', () => {
    // Each kind's top drawn speed, gibsons a second (lib/sprites: the herd's HERD_SPEED 6 for residents and the wall's,
    // a Stirring's 0.35 a tick, the visitors' and the Dart's glides, the Ray's and the Seraph's fast glides held to
    // the Ray's and the Seraph's fastest glides, one in a hundred).
    const top: Record<string, number> = {
      'wire-jelly': 6, 'glyph-moth': 6, fold: 6, 'shard-school': 6, 'eel-of-light': 6, branch: 6, lights: 6, lattice: 6, gyre: 6,
      'lamp-grid': 6, dart: 9, ray: 37, seraph: 74, 'paper-crane': 6, knot: 6, corona: 0, tessel: 6, lifeship: 2.1,
    }
    expect(Object.keys(top).sort()).toEqual([...KIND_IDS].sort())
    for (const [kind, speed] of Object.entries(top)) {
      const r = hearRadius(0.5, speed)
      expect(r, kind).toBeLessThanOrEqual(HEAR_MAX)
      if (speed <= 0) continue
      // How long before it reaches you it is heard at all, and clearly.
      const heard = r / speed, clear = (CLEAR_SHARE * r) / speed
      expect(heard, kind).toBeGreaterThanOrEqual(Math.min(LEAD_S, HEAR_MAX / speed) - 1e-9)
      expect(clear, kind).toBeGreaterThanOrEqual(Math.min(CLEAR_SHARE * LEAD_S, (CLEAR_SHARE * HEAR_MAX) / speed) - 1e-9)
      // Coming straight at you: where it is each tenth of a second.
      for (let left = heard - 0.01; left > 0; left -= 0.1) {
        const g = hearGain(speed * left, r)
        expect(g, `${kind} at ${speed} g/s, ${left.toFixed(2)} s out`).toBeGreaterThan(0)
        if (left <= clear) expect(g, `${kind} at ${speed} g/s, ${left.toFixed(2)} s out`).toBeGreaterThanOrEqual(0.5 - 1e-9)
      }
      expect(hearGain(r + 0.01, r), kind).toBe(0)
    }
    // The Seraph's fastest glides, past the cap: still clearly heard about 2 s out.
    expect((CLEAR_SHARE * hearRadius(0.5, 74)) / 74).toBeGreaterThan(1.9)
    // The fastest the cap gives its full LEAD_S: HEAR_MAX / LEAD_S, 48 gibsons a second, one glide in ten of a Seraph.
    expect(hearRadius(0, HEAR_MAX / LEAD_S)).toBe(HEAR_MAX)
  })

  it('never past HEAR_MAX, however big or fast', () => {
    expect(hearRadius(1000, 0)).toBe(HEAR_MAX)
    expect(hearRadius(0, 400)).toBe(HEAR_MAX)
    expect(hearRadius(4, HEAR_MAX / LEAD_S + 0.5)).toBe(HEAR_MAX)
    expect(hearRadius(1, 74)).toBe(HEAR_MAX)
    expect(hearRadius(Infinity, 0)).toBe(HEAR_GIBSONS)
  })

  it('the fade is still smooth over the larger radius: silent at it, rising toward you', () => {
    const r = hearRadius(6, 5)
    expect(hearGain(r, r)).toBe(0)
    expect(hearGain(r + 1, r)).toBe(0)
    let last = 0
    for (let d = r - 0.1; d >= 0; d -= 0.1) { const g = hearGain(d, r); expect(g).toBeGreaterThan(last); last = g }
    expect(hearGain(0, r)).toBe(1)
    // Heard where a small one would not be.
    expect(hearGain(49, r)).toBeGreaterThan(0)
    expect(hearGain(49)).toBe(0)
    // A radius past HEAR_MAX is held to it, and one under HEAR_GIBSONS raised to it.
    expect(hearGain(HEAR_MAX + 1, 500)).toBe(0)
    expect(hearGain(47, 1)).toBeGreaterThan(0)
  })

  it('the loudest sound, not the nearest: a far fast one heard over a near small one at its edge', () => {
    const picked = pickVoices([near('small', 'lattice', 46), { ...near('fast', 'ray', 60), r: 160 }], 1)
    expect(picked.map((p) => p.id)).toEqual(['fast'])
  })

  it('the cap on voices holds with large radii', () => {
    const b = bank()
    b.update(KIND_IDS.slice(0, MAX_VOICES + 4).map((k, i) => ({ ...near(`s${i}`, k, 10 + i), r: HEAR_MAX })))
    expect(b.voices).toBe(MAX_VOICES)
  })
})

describe('every kind its own sound', () => {
  it('each kind has a sound, and no two kinds share one', () => {
    expect(KIND_IDS.length).toBe(18)
    for (const id of KIND_IDS) expect(SOUND_OF[id], id).toBeDefined()
    expect(Object.keys(SOUND_OF).sort()).toEqual([...KIND_IDS].sort())
    expect(new Set(Object.values(SOUND_OF)).size).toBe(KIND_IDS.length)
  })

  it('the Stirring, the Seraph and the Lights have theirs', () => {
    expect(SOUND_OF.lifeship).toBe('bells')
    expect(SOUND_OF.seraph).toBe('fire')
    expect(SOUND_OF.lights).toBe('ember')
  })

  it('every sound has its own recorded loop, at the loop points of its file', () => {
    const files = new Set<string>()
    const expected: Record<string, [string, number]> = {
      breath: ['wire-jelly.mp3', 10.3], flutter: ['glyph-moth.mp3', 8.3], fold: ['fold.mp3', 12.3], glass: ['shard-school.mp3', 11.3],
      glide: ['eel-of-light.mp3', 10.3], wood: ['branch.mp3', 13.3], ember: ['lights.mp3', 9.3], crystal: ['lattice.mp3', 12.3],
      circle: ['gyre.mp3', 7.7112], blips: ['lamp-grid.mp3', 7.5], whistle: ['dart.mp3', 6.3], sweep: ['ray.mp3', 10.3],
      fire: ['seraph.mp3', 12.3], paper: ['paper-crane.mp3', 9.3], twang: ['knot.mp3', 11.3], fizz: ['corona.mp3', 8.3],
      hum: ['tessel.mp3', 12.3], bells: ['lifeship.mp3', 14.3],
    }
    for (const [kind, sound] of Object.entries(SOUND_OF)) {
      const l = SPRITE_LOOPS[sound]
      expect(l, sound).toBeDefined()
      // Each file is named for its kind.
      expect(l.file).toBe(`${kind}.mp3`)
      expect([l.file, l.loopEnd]).toEqual(expected[sound])
      expect(l.loopStart).toBe(0.3)
      files.add(l.file)
    }
    expect(files.size).toBe(KIND_IDS.length)
  })

  it('every loop file is in public/audio/sprites, credited, and nothing else is there', () => {
    const dir = join(__dirname, '../../../../public/audio/sprites')
    const there = readdirSync(dir).sort()
    const files = Object.values(SPRITE_LOOPS).map((l) => l.file)
    expect(there).toEqual([...files, 'CREDITS.md'].sort())
    let bytes = 0
    for (const f of files) { const n = statSync(join(dir, f)).size; expect(n, f).toBeGreaterThan(40_000); expect(n, f).toBeLessThan(160_000); bytes += n }
    expect(bytes).toBeLessThan(1.6e6)
    const credits = readFileSync(join(dir, 'CREDITS.md'), 'utf8')
    for (const kind of KIND_IDS) expect(credits, kind).toContain(`(\`${kind}\`)`)
    expect(credits).not.toMatch(/mixkit/i)
    expect(spriteLoopUrl('ray.mp3')).toMatch(/audio\/sprites\/ray\.mp3$/)
  })

  it('a loop plays from its file, looped at its loop points, from its own place in the loop', () => {
    const b = bank()
    b.update([near('sprite-7', 'tessel', 1)])
    const [src] = fake.sources.filter((x) => x.kind === 'buffer')
    expect(src.buffer).toBe(BUFFER)
    expect(src.looped).toBe(true)
    expect(src.loopStart).toBe(0.3)
    expect(src.loopEnd).toBe(12.3)
    expect(src.offset).toBeCloseTo(0.3 + startShareOf('sprite-7') * 12, 9)
    expect(src.offset!).toBeGreaterThanOrEqual(0.3)
    expect(src.offset!).toBeLessThan(12.3)
    expect(src.rate[0]).toBeCloseTo(1 + RATE_SPREAD * varyOf('sprite-7'), 9)
  })

  it('a loop end past a shorter decoded file is held to the file', () => {
    const short = { duration: 9 } as unknown as AudioBuffer
    const b = new SpriteSoundBank({ allowed: () => true, later: () => undefined, clock: () => 0, files: { get: () => short } })
    b.update([near('a', 'tessel', 1)])
    expect(fake.sources[0].loopEnd).toBe(9)
  })

  it('the Gyre circles side to side; no other loop does', () => {
    const b = bank()
    b.update([near('g', 'gyre', 1)])
    const lfo = fake.sources.find((x) => x.kind === 'osc')
    expect(lfo?.freqs[0]).toBeCloseTo(GYRE_PAN_HZ, 1)
    const c = fakeContext()
    audio.ctx = c.ctx
    const o = bank()
    o.update([near('l', 'lattice', 1)])
    expect(c.sources.filter((x) => x.kind === 'osc')).toHaveLength(0)
  })

  it('two of a kind are not one loop doubled', () => {
    expect(varyOf('a')).not.toBe(varyOf('b'))
    expect(startShareOf('a')).not.toBe(startShareOf('b'))
    for (const id of ['x', 'sprite-1', 'trail:abc']) {
      expect(varyOf(id)).toBeGreaterThanOrEqual(-1); expect(varyOf(id)).toBeLessThanOrEqual(1)
      expect(startShareOf(id)).toBeGreaterThanOrEqual(0); expect(startShareOf(id)).toBeLessThan(1)
    }
  })

  it('a kind with no sound (a later version of the app) is silent', () => {
    expect(pickVoices([near('a', 'not-a-kind', 1), { id: 'b', kindId: undefined, d: 1, pan: 0 }])).toEqual([])
  })
})

describe('the loudest few only', () => {
  it('pickVoices: in range only, the nearest first, at most MAX_VOICES (8)', () => {
    expect(MAX_VOICES).toBe(8)
    const heard = [near('far', 'gyre', OUT), near('c', 'fold', 3), near('a', 'lattice', 0.5), near('d', 'knot', 4), near('b', 'lights', 1), near('e', 'dart', 4.5)]
    expect(pickVoices(heard).map((v) => v.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(pickVoices(heard, 3).map((v) => v.id)).toEqual(['a', 'b', 'c'])
  })

  it('the bank never sounds more than MAX_VOICES, and stops a sprite that leaves range', () => {
    const b = bank()
    const kinds = KIND_IDS.slice(0, MAX_VOICES + 2)
    const ids = (from: number, n = MAX_VOICES) => Array.from({ length: n }, (_, i) => `s${from + i}`)
    b.update(kinds.map((k, i) => near(`s${i}`, k, 0.3 * i)))
    expect(b.voices).toBe(MAX_VOICES)
    expect(b.sounding().map((s) => s.id)).toEqual(ids(0))
    // s0 walks away: it trails off, holding its place, then s(MAX_VOICES) takes it.
    b.update(kinds.map((k, i) => near(`s${i}`, k, i === 0 ? OUT : 0.3 * i)))
    expect(b.voices).toBe(MAX_VOICES)
    expect(b.sounding().map((s) => s.id).sort()).toEqual(ids(0).sort())
    fake.ctx.currentTime += TAIL_S
    b.update(kinds.map((k, i) => near(`s${i}`, k, i === 0 ? OUT : 0.3 * i)))
    expect(b.voices).toBe(MAX_VOICES)
    expect(b.sounding().map((s) => s.id).sort()).toEqual(ids(1).sort())
    // All gone out of range: each trails off, then every voice stops, and its nodes are let go.
    b.update(kinds.map((k, i) => near(`s${i}`, k, OUT + i)))
    expect(b.voices).toBe(MAX_VOICES)
    fake.ctx.currentTime += TAIL_S
    b.update(kinds.map((k, i) => near(`s${i}`, k, OUT + i)))
    expect(b.voices).toBe(0)
    expect(fake.sounding(fake.ctx.currentTime + 1)).toBe(0)
    for (const f of later) f()
    expect(fake.gains.filter((g) => g.disconnected).length).toBeGreaterThanOrEqual(MAX_VOICES + 1)
  })

  it('a sounding sprite keeps its place unless a newcomer is clearly nearer', () => {
    const b = bank()
    // The crowd fills every place, the last at 17 gibsons.
    const full = crowd(MAX_VOICES, 10, 1)
    const last = full[MAX_VOICES - 1]
    b.update([...full, near('d', 'knot', 20)])
    expect(b.sounding().map((s) => s.id)).toEqual(full.map((c) => c.id))
    // d edges a little nearer than the last: the last keeps its place.
    b.update([...full, near('d', 'knot', last.d - 1)])
    expect(b.sounding().map((s) => s.id).sort()).toEqual(full.map((c) => c.id).sort())
    // d comes clearly nearer (by KEEP_SHARE of the radius): it takes the last's place.
    b.update([...full, near('d', 'knot', last.d - KEEP_SHARE * HEAR_GIBSONS - 0.5)])
    expect(b.sounding().map((s) => s.id).sort()).toEqual([...full.slice(0, -1).map((c) => c.id), 'd'].sort())
  })

  it('several together are turned down alike, their power never past TOGETHER_MOST voices; a crowd of far ones is not', () => {
    const b = bank()
    b.update([near('a', 'lattice', 0), near('b', 'gyre', 0), near('c', 'fold', 0)])
    const power = Math.sqrt(b.sounding().reduce((t, s) => t + (s.gain / LOOP_GAIN) ** 2, 0))
    expect(power).toBeCloseTo(TOGETHER_MOST, 6)
    // One alone is at its full level.
    const one = bank()
    one.update([near('a', 'lattice', 0)])
    expect(one.sounding()[0].gain).toBeCloseTo(LOOP_GAIN, 6)
    // Every place taken by far ones (about a fifth of their level each): each as loud as alone.
    const far = bank()
    far.update(crowd(MAX_VOICES, 42, 0))
    for (const s of far.sounding()) expect(s.gain).toBeCloseTo(hearGain(42) * LOOP_GAIN, 6)
    expect(hearGain(42)).toBeLessThan(0.25)
  })

  it('nothing is made with nothing in range', () => {
    const b = bank()
    b.update([near('a', 'gyre', HEAR_GIBSONS), near('b', 'fold', 300)])
    expect(fake.sources.length).toBe(0)
    expect(b.voices).toBe(0)
  })

  it('louder as you come nearer, and never past its level', () => {
    const b = bank()
    b.update([near('a', 'lattice', 40)])
    const far = b.sounding()[0].gain
    b.update([near('a', 'lattice', 10)])
    const close = b.sounding()[0].gain
    expect(close).toBeGreaterThan(far)
    b.update([near('a', 'lattice', 0)])
    expect(b.sounding()[0].gain).toBeCloseTo(LOOP_GAIN, 6)
    // The same level for every kind.
    const k = bank()
    k.update([near('c', 'corona', 0)])
    expect(k.sounding()[0].gain).toBeCloseTo(LOOP_GAIN, 6)
  })
})

describe('what keeps it quiet', () => {
  it('with the gates shut nothing starts, and what sounds fades out and stops', () => {
    const b = bank()
    allowedNow.v = false
    b.update([near('a', 'gyre', 1)])
    expect(b.voices).toBe(0)
    expect(fake.sources.length).toBe(0)
    allowedNow.v = true
    b.update([near('a', 'gyre', 1)])
    expect(b.voices).toBe(1)
    allowedNow.v = false
    b.update([near('a', 'gyre', 1)])
    expect(b.voices).toBe(0)
    expect(fake.sounding(fake.ctx.currentTime + 1)).toBe(0)
  })

  it('MUTE ALL and the Sound effects switch, through the real gates, at once even with no frame drawn', () => {
    const b = gated()
    const off = installSpriteSoundGates(b)
    try {
      b.update([near('a', 'seraph', 1)])
      expect(b.voices).toBe(1)
      useSoundMutes.setState({ master: true })
      expect(b.voices).toBe(0)
      b.update([near('a', 'seraph', 1)])
      expect(b.voices).toBe(0)
      useSoundMutes.setState({ master: false })
      b.update([near('a', 'seraph', 1)])
      expect(b.voices).toBe(1)
      setSfxOn(false)
      expect(b.voices).toBe(0)
      b.update([near('a', 'seraph', 1)])
      expect(b.voices).toBe(0)
    } finally {
      setSfxOn(true)
      off()
    }
  })

  it('TV on keeps it quiet', () => {
    const b = gated()
    setTvOn(true)
    b.update([near('a', 'knot', 1)])
    expect(b.voices).toBe(0)
  })

  it('a page hidden silences it', () => {
    const heard: (() => void)[] = []
    const doc = { visibilityState: 'visible', addEventListener: (_k: string, f: () => void) => { heard.push(f) }, removeEventListener: () => undefined }
    vi.stubGlobal('document', doc)
    try {
      const b = gated()
      const off = installSpriteSoundGates(b)
      b.update([near('a', 'knot', 1)])
      expect(b.voices).toBe(1)
      doc.visibilityState = 'hidden'
      for (const f of heard) f()
      expect(b.voices).toBe(0)
      b.update([near('a', 'knot', 1)])
      expect(b.voices).toBe(0)
      off()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('while the browser holds sound back nothing is made, sound is asked for, and the context woken at most once a second', () => {
    fake = fakeContext('suspended')
    audio.ctx = fake.ctx
    let wants = 0
    let wakes = 0
    const b = new SpriteSoundBank({ allowed: () => true, later: () => undefined, clock: () => clock.ms, files: ready, want: () => { wants++ }, wake: () => { wakes++ } })
    for (const ms of [0, 100, 500, WAKE_MS - 1]) { clock.ms = ms; b.update([near('a', 'knot', 1)]) }
    expect(b.voices).toBe(0)
    expect(fake.sources.length).toBe(0)
    expect(wants).toBe(4)
    expect(wakes).toBe(1)
    clock.ms = WAKE_MS
    b.update([near('a', 'knot', 1)])
    expect(wakes).toBe(2)
  })

  it('when the frames stop (the workshop bench, a game), the watchdog trails every voice off; frames back in time carry on', () => {
    expect(STALE_MS).toBe(1500)
    const b = bank()
    clock.ms = 1000
    b.update([near('a', 'seraph', 1)])
    b.watch()
    expect(b.sounding()).toMatchObject([{ id: 'a', tail: false }])
    clock.ms = 1000 + STALE_MS - 1
    b.watch()
    expect(b.sounding()).toMatchObject([{ id: 'a', tail: false }])
    clock.ms = 1000 + STALE_MS + 1
    b.watch()
    // Trailing off over TAIL_S, not cut: still playing.
    expect(b.sounding()).toMatchObject([{ id: 'a', tail: true }])
    expect(fake.gains[0].constants[fake.gains[0].constants.length - 1]).toBeCloseTo(TAIL_S / 5, 9)
    expect(fake.sounding(fake.ctx.currentTime + 1)).toBe(1)
    // A hitch: frames back within the tail, the same loop carries on, no restart.
    b.update([near('a', 'seraph', 1)])
    expect(b.sounding()).toMatchObject([{ id: 'a', tail: false }])
    expect(fake.sources.filter((x) => x.kind === 'buffer')).toHaveLength(1)
    // Frames gone for good: once its tail is done it stops.
    clock.ms += STALE_MS + 1
    b.watch()
    fake.ctx.currentTime += TAIL_S
    b.watch()
    expect(b.voices).toBe(0)
    expect(fake.sounding(fake.ctx.currentTime + 1)).toBe(0)
  })

  it('the gates run the watchdog on a timer', () => {
    vi.useFakeTimers()
    try {
      const b = bank()
      const off = installSpriteSoundGates(b, () => true)
      clock.ms = 0
      b.update([near('a', 'seraph', 1)])
      clock.ms = STALE_MS + WATCH_MS
      vi.advanceTimersByTime(WATCH_MS * 3)
      expect(b.sounding()).toMatchObject([{ id: 'a', tail: true }])
      fake.ctx.currentTime += TAIL_S
      vi.advanceTimersByTime(WATCH_MS * 2)
      expect(b.voices).toBe(0)
      off()
    } finally {
      vi.useRealTimers()
    }
  })

  it('going away (the scene unmounted) stops every voice', () => {
    const b = bank()
    const off = installSpriteSoundGates(b, () => true)
    b.update([near('a', 'corona', 1), near('b', 'tessel', 2)])
    expect(b.voices).toBe(2)
    off()
    expect(b.voices).toBe(0)
    expect(fake.sounding(fake.ctx.currentTime + 1)).toBe(0)
  })
})

describe('the loops are fetched only when a kind comes near', () => {
  /** A file fetcher that answers when told, and records what it was asked. */
  function files() {
    const asked: string[] = []
    const pending: { url: string; ok: (b: ArrayBuffer) => void; fail: (e: Error) => void }[] = []
    const now = { ms: 0 }
    const decoded: string[] = []
    const loops = new SpriteLoopFiles({
      fetch: (url) => new Promise<ArrayBuffer>((ok, fail) => { asked.push(url); pending.push({ url, ok, fail }) }),
      decode: async (_ac, bytes) => { if (bytes.byteLength === 0) throw new Error('cannot decode'); decoded.push(String(bytes.byteLength)); return BUFFER },
      clock: () => now.ms,
    })
    return { loops, asked, pending, now, decoded }
  }
  const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve() }
  const fileBank = (loops: SpriteLoopFiles): SpriteSoundBank => new SpriteSoundBank({ allowed: () => allowedNow.v, later: () => undefined, clock: () => clock.ms, files: loops })

  it('nothing is fetched until a sprite of the kind is in range, then its one file, once', async () => {
    const f = files()
    const b = fileBank(f.loops)
    b.update([])
    b.update([near('far', 'seraph', OUT + 10), near('far2', 'ray', OUT)])
    expect(f.asked).toEqual([])
    // A Seraph comes near: only its file is asked for, and it is silent until the file is decoded.
    b.update([near('s', 'seraph', 2)])
    b.update([near('s', 'seraph', 1.9)])
    expect(f.asked).toHaveLength(1)
    expect(f.asked[0]).toMatch(/audio\/sprites\/seraph\.mp3$/)
    expect(b.voices).toBe(0)
    expect(fake.sources).toHaveLength(0)
    f.pending[0].ok(new ArrayBuffer(8))
    await flush()
    expect(f.loops.has(fake.ctx as unknown as AudioContext, 'fire')).toBe(true)
    // Decoded: the next update brings it in, fading up from silence.
    b.update([near('s', 'seraph', 1.8)])
    expect(b.voices).toBe(1)
    expect(fake.gains[0].values[0]).toBe(0)
    // A second of the kind, and the first again later: never fetched again.
    b.update([near('s', 'seraph', 1.8), near('s2', 'seraph', 1)])
    expect(b.voices).toBe(2)
    expect(f.asked).toHaveLength(1)
    // Another kind: its own file only.
    b.update([near('s', 'seraph', 1.8), near('k', 'knot', 1)])
    expect(f.asked).toHaveLength(2)
    expect(f.asked[1]).toMatch(/audio\/sprites\/knot\.mp3$/)
  })

  it('a kind near enough to follow has its file fetched before one is heard, once', () => {
    const f = files()
    const b = fileBank(f.loops)
    b.prefetch(['seraph', 'not-a-kind'])
    b.prefetch(['seraph'])
    expect(f.asked).toHaveLength(1)
    expect(f.asked[0]).toMatch(/audio\/sprites\/seraph\.mp3$/)
    expect(b.voices).toBe(0)
  })

  it('muted, nothing is fetched', () => {
    const f = files()
    const b = fileBank(f.loops)
    allowedNow.v = false
    b.update([near('s', 'seraph', 1)])
    b.prefetch(['seraph', 'knot'])
    expect(f.asked).toEqual([])
  })

  it('a file that will not come is silent, never throws, and is asked again only after a growing pause', async () => {
    const f = files()
    const b = fileBank(f.loops)
    b.update([near('d', 'dart', 1)])
    expect(f.asked).toHaveLength(1)
    f.pending[0].fail(new Error('offline'))
    await flush()
    // Every update for the next RETRY_MS: silent, and not asked again.
    for (let t = 0; t < RETRY_MS; t += 100) { f.now.ms = t; expect(() => b.update([near('d', 'dart', 1)])).not.toThrow() }
    expect(f.asked).toHaveLength(1)
    expect(b.voices).toBe(0)
    f.now.ms = RETRY_MS
    b.update([near('d', 'dart', 1)])
    expect(f.asked).toHaveLength(2)
    f.pending[1].fail(new Error('offline'))
    await flush()
    // Four times longer the second time.
    f.now.ms = RETRY_MS + RETRY_MS * 4 - 1
    b.update([near('d', 'dart', 1)])
    expect(f.asked).toHaveLength(2)
    f.now.ms = RETRY_MS + RETRY_MS * 4
    b.update([near('d', 'dart', 1)])
    expect(f.asked).toHaveLength(3)
    // Then it comes: it sounds.
    f.pending[2].ok(new ArrayBuffer(8))
    await flush()
    b.update([near('d', 'dart', 1)])
    expect(b.voices).toBe(1)
    expect(RETRY_MAX_MS).toBeGreaterThan(RETRY_MS)
  })

  it('a fetch that throws at once is the same: silent, paused', () => {
    const asked: string[] = []
    const loops = new SpriteLoopFiles({ fetch: (url) => { asked.push(url); throw new Error('no fetch here') }, clock: () => 0 })
    const b = fileBank(loops)
    for (let i = 0; i < 50; i++) expect(() => b.update([near('d', 'dart', 1)])).not.toThrow()
    expect(asked).toHaveLength(1)
    expect(b.voices).toBe(0)
  })

  it('a file that came and will not decode is never asked again', async () => {
    const f = files()
    const b = fileBank(f.loops)
    b.update([near('c', 'corona', 1)])
    f.pending[0].ok(new ArrayBuffer(0))
    await flush()
    f.now.ms = RETRY_MAX_MS * 10
    for (let i = 0; i < 20; i++) b.update([near('c', 'corona', 1)])
    expect(f.asked).toHaveLength(1)
    expect(b.voices).toBe(0)
  })
})

describe('one that is gone trails off', () => {
  const at = (t: number): void => { (fake.ctx as { currentTime: number }).currentTime = t }

  it('a sprite gone mid-sound fades out over TAIL_S from where it was, never cut short', () => {
    expect(TAIL_S).toBeCloseTo(1.5, 9)
    const b = bank()
    at(10)
    b.update([near('a', 'seraph', 1, 0.8)])
    const src = fake.sources.find((s) => s.kind === 'buffer')!
    const level = fake.gains[0]
    const targets = level.targets.length
    // It vanishes (out of view, despawned, or no longer listed).
    at(10.1)
    b.update([])
    expect(b.voices).toBe(1)
    expect(b.sounding()[0].tail).toBe(true)
    // A smooth fall to nothing: a target of 0 with a time constant of TAIL_S / 5, never a step.
    expect(level.targets.slice(targets)).toEqual([0])
    expect(level.constants[level.constants.length - 1]).toBeCloseTo(TAIL_S / 5, 9)
    expect(level.values.filter((v) => v === 0)).toHaveLength(1)
    // Still playing all through the tail, from the side it was on.
    for (let t = 10.2; t < 10.1 + TAIL_S; t += 0.1) { at(t); b.update([]) }
    expect(src.stopAt).toBeUndefined()
    expect(level.disconnected).toBe(false)
    // Then let go, by then under a hundredth of its level.
    expect(Math.exp(-5)).toBeLessThan(0.01)
    at(10.1 + TAIL_S)
    b.update([])
    expect(b.voices).toBe(0)
    expect(src.stopAt).toBeGreaterThanOrEqual(10.1 + TAIL_S)
    for (const f of later) f()
    expect(level.disconnected).toBe(true)
  })

  it('leaving its range trails off the same way', () => {
    const b = bank()
    at(10)
    b.update([near('a', 'knot', 1)])
    b.update([near('a', 'knot', OUT)])
    expect(b.sounding()).toMatchObject([{ id: 'a', tail: true }])
  })

  it('a quick one passing keeps its place among the MAX_VOICES while it trails off, against anything quieter', () => {
    const b = bank()
    at(10)
    const rest = crowd(MAX_VOICES - 1)
    b.update([...rest, near('fast', 'seraph', 1.4)])
    expect(b.voices).toBe(MAX_VOICES)
    // The Seraph is gone; a Knot near the edge of its range comes in, quieter than the Seraph's tail.
    const others = [...rest, near('k', 'knot', 0.9 * HEAR_GIBSONS)]
    const ids = (last: string) => [...rest.map((c) => c.id), last].sort()
    at(10.1)
    b.update(others)
    expect(b.sounding().map((s) => s.id).sort()).toEqual(ids('fast'))
    at(10.3)
    b.update(others)
    expect(b.sounding().map((s) => s.id).sort()).toEqual(ids('fast'))
    // The tail has fallen under the Knot: the Knot takes the place.
    at(10.8)
    b.update(others)
    expect(b.sounding().map((s) => s.id).sort()).toEqual(ids('k'))
  })

  it('a louder newcomer takes a tail\'s place at once', () => {
    const b = bank()
    at(10)
    // The Seraph the furthest of them, so each of the rest is louder than its tail.
    const rest = crowd(MAX_VOICES - 1)
    b.update([...rest, near('fast', 'seraph', 2)])
    at(10.1)
    b.update([...rest, near('k', 'knot', 0.3)])
    expect(b.sounding().map((s) => s.id).sort()).toEqual([...rest.map((c) => c.id), 'k'].sort())
    // The tail it took the place of goes out quickly.
    const seraph = fake.sources.filter((x) => x.kind === 'buffer')[MAX_VOICES - 1]
    expect(seraph.stopAt).toBeCloseTo(10.1 + FADE_S + 0.1, 9)
  })

  it('only a sprite whose file has come takes a place: one still coming does not keep a ready one quiet', () => {
    const asked: string[] = []
    const b = new SpriteSoundBank({ allowed: () => true, later: () => undefined, clock: () => 0, files: { get: (_ac, sound) => { asked.push(sound); return sound === 'twang' ? null : BUFFER } } })
    b.update([near('k', 'knot', 0.1), near('a', 'lattice', 1), near('r', 'ray', 1.2), near('s', 'seraph', 1.4)])
    expect(b.sounding().map((x) => x.id).sort()).toEqual(['a', 'r', 's'])
    expect(asked).toContain('twang')
  })

  it('a new voice starts where it is, with no glide in from the middle', () => {
    const b = bank()
    b.update([near('a', 'knot', 1, 0.8)])
    expect(fake.pans[0].values[0]).toBeCloseTo(0.8 * PAN_SHARE, 9)
    expect(fake.pans[0].targets).toHaveLength(0)
  })

  it('one that comes back while trailing off carries on, the same loop', () => {
    const b = bank()
    at(10)
    b.update([near('a', 'branch', 1)])
    at(10.3)
    b.update([])
    at(10.6)
    b.update([near('a', 'branch', 1)])
    expect(b.sounding()).toMatchObject([{ id: 'a', tail: false }])
    expect(fake.sources.filter((s) => s.kind === 'buffer')).toHaveLength(1)
    expect(fake.gains[0].targets[fake.gains[0].targets.length - 1]).toBeGreaterThan(0)
  })

  it('one a nearer one takes the place of still goes out quickly, not with a tail', () => {
    const b = bank()
    at(10)
    const rest = crowd(MAX_VOICES - 1)
    b.update([...rest, near('c', 'fold', 40)])
    b.update([...rest, near('c', 'fold', 40), near('d', 'knot', 0.2)])
    expect(b.sounding().map((s) => s.id).sort()).toEqual([...rest.map((x) => x.id), 'd'].sort())
    const c = fake.gains[MAX_VOICES - 1]
    expect(c.constants[c.constants.length - 1]).toBeCloseTo(FADE_S / 6, 9)
  })

  it('muting during a tail stops it at once', () => {
    const b = bank()
    at(10)
    b.update([near('a', 'seraph', 1)])
    b.update([])
    expect(b.voices).toBe(1)
    allowedNow.v = false
    b.update([])
    expect(b.voices).toBe(0)
    expect(fake.sounding(10 + FADE_S + 0.2)).toBe(0)
  })

  it('the watchdog lets a finished tail go even with no update', () => {
    const b = bank()
    clock.ms = 0
    at(10)
    b.update([near('a', 'seraph', 1)])
    b.update([])
    at(10 + TAIL_S + 0.01)
    clock.ms = STALE_MS - 1
    b.watch()
    expect(b.voices).toBe(0)
  })
})
