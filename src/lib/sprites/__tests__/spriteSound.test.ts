/**
 * spriteSound.test.ts - every sprite kind's own soft sound, heard only near it (owner, 2026-12-25;
 * lib/sprites/spriteSound.ts, spriteVoices.ts, spriteSoundBank.ts). Silent from HEAR_GIBSONS out and rising toward
 * you; every kind its own sound; the nearest MAX_VOICES only, the rest stopped; MUTE ALL, the Sound effects switch
 * and a hidden page keep it quiet. The audio context is a recording fake; nothing plays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const audio = vi.hoisted(() => ({ ctx: null as unknown }))
vi.mock('../../audioContext', () => ({ audioContext: () => audio.ctx, wantSound: () => undefined }))
vi.mock('../../audioWake', () => ({ wakeAudio: () => undefined, whenRunning: () => true, SFX_LATE_MS: 400 }))

import { HEAR_GIBSONS, HEAR_MAX, KEEP_MARGIN, KIND_IDS, LEAD_S, MAX_VOICES, SIZE_SHARE, SOUND_OF, hearGain, hearRadius, pickVoices, type HeardSprite } from '../spriteSound'
import { LOOKAHEAD, SOUND_LEVEL, SOUND_VOICES, SPRITE_PEAK, varyOf } from '../spriteVoices'
import { installSpriteSoundGates, SpriteSoundBank, STALE_MS, TOGETHER_MOST, WATCH_MS } from '../spriteSoundBank'
import { useSoundMutes } from '../../../store/useSoundMutes'
import { forgetSfxSwitch, setSfxOn } from '../../../store/sfxSwitch'
import { setBroadcastForTest } from '../../tv/broadcast'
import { setTvOn } from '../../../store/tvOn'

interface Src { kind: string; type?: string; freqs: number[]; started: boolean; stopAt?: number; looped?: boolean; rate?: number }
interface Flt { type: string; freqs: number[]; q: number[] }

/** A fake audio context recording every source (started, stopped), filter and gain, enough for every voice. */
function fakeContext(state: 'running' | 'suspended' = 'running') {
  const sources: Src[] = []
  const filters: Flt[] = []
  const gains: { values: number[]; targets: number[]; disconnected: boolean }[] = []
  const destination = { name: 'destination' }
  const param = (rec?: number[], targets?: number[]) => ({
    value: 0,
    setValueAtTime: (v: number) => { rec?.push(v) },
    exponentialRampToValueAtTime: (v: number) => { rec?.push(v) },
    linearRampToValueAtTime: (v: number) => { rec?.push(v) },
    setTargetAtTime: (v: number) => { targets?.push(v) },
  })
  const node = <T extends object>(extra: T) => ({ connect: (to: unknown) => to, disconnect: () => undefined, ...extra })
  const source = (kind: string) => {
    const s: Src = { kind, freqs: [], started: false }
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
      const g = { values: [] as number[], targets: [] as number[], disconnected: false }
      gains.push(g)
      return node({ gain: param(g.values, g.targets), disconnect: () => { g.disconnected = true } })
    },
    createStereoPanner: () => node({ pan: param() }),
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
      const s = source('noise')
      return node({
        buffer: null as unknown,
        set loop(l: boolean) { s.looped = l },
        playbackRate: param([] as number[]),
        start: () => { s.started = true },
        stop: (t: number) => { s.stopAt = t },
      })
    },
    createBuffer: (_c: number, n: number) => { const d = new Float32Array(n); return { getChannelData: () => d } },
    createPeriodicWave: () => ({}),
  }
  /** Sources started and not stopped by `t`. */
  const sounding = (t: number) => sources.filter((s) => s.started && (s.stopAt === undefined || s.stopAt > t)).length
  return { ctx, sources, filters, gains, sounding }
}

let fake: ReturnType<typeof fakeContext>
const allowedNow = { v: true }
const later: (() => void)[] = []
const clock = { ms: 0 }
const bank = (): SpriteSoundBank => new SpriteSoundBank({ allowed: () => allowedNow.v, later: (f) => { later.push(f) }, clock: () => clock.ms })
const near = (id: string, kindId: string, d: number, pan = 0): HeardSprite => ({ id, kindId, d, pan })

beforeEach(() => {
  fake = fakeContext()
  audio.ctx = fake.ctx
  allowedNow.v = true
  later.length = 0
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
  it('silent at HEAR_GIBSONS (5) and beyond', () => {
    expect(HEAR_GIBSONS).toBe(5)
    for (const d of [5, 5.0001, 6, 50, Infinity, NaN]) expect(hearGain(d)).toBe(0)
  })

  it('rises smoothly toward you, to all of it touching', () => {
    let last = 0
    for (let d = 4.9; d >= 0; d -= 0.1) {
      const g = hearGain(d)
      expect(g).toBeGreaterThan(last)
      last = g
    }
    expect(hearGain(0)).toBe(1)
    expect(hearGain(-1)).toBe(1)
    // No edge: barely there just inside the range.
    expect(hearGain(4.9)).toBeLessThan(0.002)
  })

  it('never loud: next to it, each sound is under the peak, well below the message chime', () => {
    expect(SPRITE_PEAK).toBeLessThan(0.08)
    for (const level of Object.values(SOUND_LEVEL)) expect(level).toBeGreaterThan(0)
  })
})

describe('a bigger or faster sprite is heard from further', () => {
  it('a small, slow sprite: HEAR_GIBSONS, never less', () => {
    expect(hearRadius(0, 0)).toBe(HEAR_GIBSONS)
    expect(hearRadius(-3, -2)).toBe(HEAR_GIBSONS)
    expect(hearRadius(NaN, 0)).toBe(HEAR_GIBSONS)
    // A resident (body 0.3 to 1.5 gibsons, all but still): barely past 5.
    expect(hearRadius(1, 0.01)).toBeLessThan(6)
  })

  it('grows with its size and with its speed, each alone and both together', () => {
    expect(hearRadius(10, 0)).toBeCloseTo(HEAR_GIBSONS + SIZE_SHARE * 10, 9)
    expect(hearRadius(0, 4)).toBeCloseTo(HEAR_GIBSONS + LEAD_S * 4, 9)
    expect(hearRadius(4, 3)).toBeGreaterThan(hearRadius(4, 1))
    expect(hearRadius(8, 1)).toBeGreaterThan(hearRadius(2, 1))
  })

  it('a fast one is heard about LEAD_S before it reaches you', () => {
    const speed = 8
    const r = hearRadius(0, speed)
    expect((r - HEAR_GIBSONS) / speed).toBeCloseTo(LEAD_S, 9)
  })

  it('never past HEAR_MAX, however big or fast', () => {
    expect(hearRadius(1000, 0)).toBe(HEAR_MAX)
    expect(hearRadius(0, 400)).toBe(HEAR_MAX)
    expect(hearRadius(4, 38)).toBe(HEAR_MAX)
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
    expect(hearGain(7, r)).toBeGreaterThan(0)
    expect(hearGain(7)).toBe(0)
    // A radius past HEAR_MAX is held to it, and one under HEAR_GIBSONS raised to it.
    expect(hearGain(HEAR_MAX + 1, 500)).toBe(0)
    expect(hearGain(4.5, 1)).toBeGreaterThan(0)
  })

  it('the loudest sound, not the nearest: a far fast one heard over a near small one at its edge', () => {
    const picked = pickVoices([near('small', 'lattice', 4.8), { ...near('fast', 'ray', 6), r: 20 }], 1)
    expect(picked.map((p) => p.id)).toEqual(['fast'])
  })

  it('the cap on voices holds with large radii', () => {
    const b = bank()
    b.update(KIND_IDS.slice(0, 8).map((k, i) => ({ ...near(`s${i}`, k, 10 + i), r: HEAR_MAX })))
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

  it("the Stirring's bells wander through their arpeggio at uneven times, never one fixed pattern", () => {
    const f = fakeContext()
    const v = SOUND_VOICES.bells(f.ctx as unknown as AudioContext, f.ctx.destination as unknown as AudioNode, 0, 0.3)
    for (let t = 0; t < 30; t += 0.1) v.tick(t)
    const firsts = f.sources.filter((s) => s.freqs[0] < 2100).map((s) => Math.round(s.freqs[0]))
    expect(new Set(firsts).size).toBeGreaterThanOrEqual(4)
    // Not a strict cycle: the run of notes does not simply repeat every few.
    const strict = [2, 3, 4, 5, 6].some((p) => firsts.slice(p).every((x, i) => x === firsts[i]))
    expect(strict).toBe(false)
    // High and soft: every bell above the Lattice and under the glass's lowest note.
    for (const x of firsts) { expect(x).toBeGreaterThan(800); expect(x).toBeLessThan(2100) }
  })

  it('every sound has a voice and a level, and each voice is made differently', () => {
    const shapes = new Set<string>()
    for (const sound of Object.values(SOUND_OF)) {
      expect(SOUND_VOICES[sound], sound).toBeTypeOf('function')
      expect(SOUND_LEVEL[sound], sound).toBeGreaterThan(0)
      const f = fakeContext()
      const v = SOUND_VOICES[sound](f.ctx as unknown as AudioContext, f.ctx.destination as unknown as AudioNode, 0, 0)
      for (let t = 0; t < 4; t += 0.1) v.tick(t)
      const shape = JSON.stringify({
        src: f.sources.map((s) => [s.kind, s.type, s.freqs.slice(0, 2).map((x) => Math.round(x))]).sort(),
        flt: f.filters.map((x) => [x.type, x.freqs[0]]).sort(),
      })
      expect(f.sources.length, sound).toBeGreaterThan(0)
      expect(shapes.has(shape), `${sound} is made like another`).toBe(false)
      shapes.add(shape)
    }
  })

  it('a voice with notes schedules only a little ahead, and nothing once stopped', () => {
    const f = fakeContext()
    const v = SOUND_VOICES.blips(f.ctx as unknown as AudioContext, f.ctx.destination as unknown as AudioNode, 0, 0)
    v.tick(0)
    const first = f.sources.length
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThanOrEqual(Math.ceil(LOOKAHEAD / 0.17) + 1)
    v.stop(0.5)
    v.tick(2)
    expect(f.sources.length).toBe(first)
  })

  it('two of a kind are not one loop doubled', () => {
    expect(varyOf('a')).not.toBe(varyOf('b'))
    for (const id of ['x', 'sprite-1', 'trail:abc']) { expect(varyOf(id)).toBeGreaterThanOrEqual(-1); expect(varyOf(id)).toBeLessThanOrEqual(1) }
  })

  it('a kind with no sound (a later version of the app) is silent', () => {
    expect(pickVoices([near('a', 'not-a-kind', 1), { id: 'b', kindId: undefined, d: 1, pan: 0 }])).toEqual([])
  })
})

describe('the nearest few only', () => {
  it('pickVoices: in range only, the nearest first, at most MAX_VOICES', () => {
    expect(MAX_VOICES).toBe(3)
    const heard = [near('far', 'gyre', 6), near('c', 'fold', 3), near('a', 'lattice', 0.5), near('d', 'knot', 4), near('b', 'lights', 1), near('e', 'dart', 4.5)]
    expect(pickVoices(heard).map((v) => v.id)).toEqual(['a', 'b', 'c'])
  })

  it('the bank never sounds more than MAX_VOICES, and stops a sprite that leaves range', () => {
    const b = bank()
    const kinds = KIND_IDS.slice(0, 10)
    b.update(kinds.map((k, i) => near(`s${i}`, k, 0.3 * i)))
    expect(b.voices).toBe(MAX_VOICES)
    expect(b.sounding().map((s) => s.id)).toEqual(['s0', 's1', 's2'])
    // s0 walks away: s3 takes its place, s0 fades and its sources stop.
    b.update(kinds.map((k, i) => near(`s${i}`, k, i === 0 ? 9 : 0.3 * i)))
    expect(b.voices).toBe(MAX_VOICES)
    expect(b.sounding().map((s) => s.id).sort()).toEqual(['s1', 's2', 's3'])
    // All gone out of range: every voice stops, and its nodes are let go.
    b.update(kinds.map((k, i) => near(`s${i}`, k, 9 + i)))
    expect(b.voices).toBe(0)
    expect(fake.sounding(fake.ctx.currentTime + 1)).toBe(0)
    for (const f of later) f()
    expect(fake.gains.filter((g) => g.disconnected).length).toBeGreaterThanOrEqual(4)
  })

  it('a sounding sprite keeps its place unless a newcomer is clearly nearer', () => {
    const b = bank()
    b.update([near('a', 'lattice', 1), near('b', 'gyre', 1.2), near('c', 'fold', 1.4), near('d', 'knot', 2)])
    expect(b.sounding().map((s) => s.id)).toEqual(['a', 'b', 'c'])
    // d edges a little nearer than c: c keeps its place.
    b.update([near('a', 'lattice', 1), near('b', 'gyre', 1.2), near('c', 'fold', 1.4), near('d', 'knot', 1.3)])
    expect(b.sounding().map((s) => s.id).sort()).toEqual(['a', 'b', 'c'])
    // d comes clearly nearer: it takes c's place.
    b.update([near('a', 'lattice', 1), near('b', 'gyre', 1.2), near('c', 'fold', 1.4), near('d', 'knot', 1.4 - KEEP_MARGIN - 0.1)])
    expect(b.sounding().map((s) => s.id).sort()).toEqual(['a', 'b', 'd'])
  })

  it('three together are turned down alike, never adding up past TOGETHER_MOST voices', () => {
    const b = bank()
    b.update([near('a', 'lattice', 0), near('b', 'gyre', 0), near('c', 'fold', 0)])
    const sum = b.sounding().reduce((t, s) => t + s.gain / SOUND_LEVEL[s.sound], 0)
    expect(sum).toBeCloseTo(TOGETHER_MOST, 6)
    // One alone is at its full level.
    const one = bank()
    one.update([near('a', 'lattice', 0)])
    expect(one.sounding()[0].gain).toBeCloseTo(SOUND_LEVEL.crystal, 6)
  })

  it('nothing is made with nothing in range', () => {
    const b = bank()
    b.update([near('a', 'gyre', 5), near('b', 'fold', 30)])
    expect(fake.sources.length).toBe(0)
    expect(b.voices).toBe(0)
  })

  it('louder as you come nearer, and never past its level', () => {
    const b = bank()
    b.update([near('a', 'lattice', 4)])
    const far = b.sounding()[0].gain
    b.update([near('a', 'lattice', 1)])
    const close = b.sounding()[0].gain
    expect(close).toBeGreaterThan(far)
    b.update([near('a', 'lattice', 0)])
    expect(b.sounding()[0].gain).toBeCloseTo(SOUND_LEVEL.crystal, 6)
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
    const b = new SpriteSoundBank({ later: () => undefined })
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
    const b = new SpriteSoundBank({ later: () => undefined })
    setTvOn(true)
    b.update([near('a', 'knot', 1)])
    expect(b.voices).toBe(0)
  })

  it('a page hidden silences it', () => {
    const heard: (() => void)[] = []
    const doc = { visibilityState: 'visible', addEventListener: (_k: string, f: () => void) => { heard.push(f) }, removeEventListener: () => undefined }
    vi.stubGlobal('document', doc)
    try {
      const b = new SpriteSoundBank({ later: () => undefined })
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

  it('while the browser holds sound back nothing is made', () => {
    fake = fakeContext('suspended')
    audio.ctx = fake.ctx
    const b = bank()
    b.update([near('a', 'knot', 1)])
    expect(b.voices).toBe(0)
    expect(fake.sources.length).toBe(0)
  })

  it('when the frames stop (the workshop bench, a game), the watchdog fades every voice out', () => {
    const b = bank()
    clock.ms = 1000
    b.update([near('a', 'seraph', 1)])
    b.watch()
    expect(b.voices).toBe(1)
    clock.ms = 1000 + STALE_MS - 1
    b.watch()
    expect(b.voices).toBe(1)
    clock.ms = 1000 + STALE_MS + 1
    b.watch()
    expect(b.voices).toBe(0)
    expect(fake.sounding(fake.ctx.currentTime + 1)).toBe(0)
    // Frames again: it comes back.
    b.update([near('a', 'seraph', 1)])
    expect(b.voices).toBe(1)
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
