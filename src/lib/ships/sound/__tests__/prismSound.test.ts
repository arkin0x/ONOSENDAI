/**
 * prismSound.test.ts: TRIARCH's PRISM laser, heard (sound/prismSound.ts). The open fan is five notes, one for each
 * color, a stack of fifths; they slide onto one note exactly as the fans close; the chimes thin out; the glass, the hum
 * and the arc come only with the lock, the arc only while a ray lands; a tap is its chord alone, a hold lets go with a
 * glass chime; and nothing is left sounding. The context is a recording fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeContext, type FakeContext, type FakeNode } from './fakeAudio'

const audio = vi.hoisted(() => ({ ctx: null as unknown, allowed: true }))
vi.mock('../../../audioContext', () => ({ audioContext: () => audio.ctx }))
vi.mock('../../../audioWake', () => ({ wakeAudio: () => undefined }))
vi.mock('../../../sfx', () => ({ sfxAllowed: () => audio.allowed }))
vi.mock('../../../blueprint/smashSound', () => ({ smashOut: (ac: { destination: unknown }) => ac.destination }))

import { PRISM_NOTES, PRISM_STRUM_S, PRISM_TAP_S, buildPrismVoice, prismClosed, prismHold, prismMix, prismPulseSound, prismRate, prismSoundTick, resetPrismSoundForTest, type PrismBuffers } from '../prismSound'
import { LOOP_PAD_S, PRISM_FILES, type PrismFile } from '../triarchFiles'
import { PRISM_FAN, PRISM_FOCUS_S, PRISM_SPECTRUM, prismAt, prismFx, resetPrismFxForTest } from '../../triarch/prism'

const buf = (s: number): AudioBuffer => ({ duration: s }) as unknown as AudioBuffer
const allBuffers = (): PrismBuffers => Object.fromEntries((Object.keys(PRISM_FILES) as PrismFile[]).map((k) => [k, buf(6)]))
const sourcesOf = (ac: FakeContext): FakeNode[] => ac.made.filter((n) => n.kind === 'source')
const playing = (ac: FakeContext, b: AudioBuffer | null | undefined): FakeNode[] => sourcesOf(ac).filter((n) => n.buffer === b)
const startOf = (n: FakeNode): number[] => (n.start as unknown as { mock: { calls: number[][] } }).mock.calls[0]
const rateOf = (n: FakeNode): number => (n.playbackRate as { target: number; value: number }).target
/** The gain a source plays into. */
const outOf = (n: FakeNode): { target: number; value: number } => ((n.outputs as FakeNode[])[0] as unknown as { gain: { target: number; value: number } }).gain

describe('the five notes', () => {
  const BASE = { bowlA: 220, bowlB: 659.26 }
  const hz = (i: number, k: number): number => BASE[PRISM_NOTES[i].file] * prismRate(i, k)

  it('one note for each color, inboard to outboard as the spectrum runs: B5 violet, E5 blue, A4 green, D4 yellow, G3 red, a stack of fifths', () => {
    expect(PRISM_NOTES).toHaveLength(PRISM_FAN)
    expect(PRISM_NOTES).toHaveLength(PRISM_SPECTRUM.length)
    expect(PRISM_NOTES.map((_, i) => Math.round(hz(i, 0)))).toEqual([988, 659, 440, 294, 196])
    for (let i = 1; i < PRISM_NOTES.length; i++) expect(hz(i - 1, 0) / hz(i, 0)).toBeCloseTo(1.5, 2)
  })

  it('they slide toward each other as the fans close and are one note, A4, when the rays are one', () => {
    for (let i = 0; i < PRISM_NOTES.length; i++) expect(hz(i, 1)).toBeCloseTo(440, 0)
    // Never apart again on the way: the spread only narrows.
    let last = Infinity
    for (let k = 0; k <= 1.0001; k += 0.1) {
      const all = PRISM_NOTES.map((_, i) => hz(i, k)), spread = Math.max(...all) / Math.min(...all)
      expect(spread).toBeLessThanOrEqual(last + 1e-9)
      last = spread
    }
    expect(last).toBeCloseTo(1, 3)
    // Even in pitch: halfway closed, each is halfway (in semitones) to the unison.
    expect(hz(0, 0.5)).toBeCloseTo(Math.sqrt(987.77 * 440), 0)
    expect(hz(4, 0.5)).toBeCloseTo(Math.sqrt(196 * 440), 0)
  })

  it('how far they have slid is the laser\'s own fan, from the design\'s table', () => {
    expect(prismClosed(0)).toBe(0)
    expect(prismClosed(1)).toBeCloseTo(1 - prismAt(1).fan / 36, 9)
    expect(prismClosed(2)).toBeCloseTo(1 - 9 / 36, 9)
    expect(prismClosed(PRISM_FOCUS_S)).toBe(1)
    expect(prismClosed(99)).toBe(1)
    expect(prismClosed(NaN)).toBe(0)
  })
})

describe('the parts, by how far the fans have closed', () => {
  it('the chimes thin out; the glass and the hum come with the lock; the arc only locked and landing', () => {
    const open = prismMix(0, 0, false), half = prismMix(0.5, 0, false), near = prismMix(0.79, 0, true), locked = prismMix(1, 0, false), hitting = prismMix(1, 1, true)
    expect(open.chimes).toBe(1)
    expect(half.chimes).toBeLessThan(0.5)
    expect(locked.chimes).toBe(0)
    expect(open.glass).toBe(0); expect(half.glass).toBe(0); expect(near.glass).toBe(0)
    expect(locked.glass).toBe(1); expect(locked.hum).toBe(1)
    expect(near.arc).toBe(0)
    expect(locked.arc).toBe(0)
    expect(hitting.arc).toBe(1)
    // The bowls stay under the glass, quieter.
    expect(open.bowls).toBe(1)
    expect(locked.bowls).toBeGreaterThan(0)
    expect(locked.bowls).toBeLessThan(0.5)
  })

  it('the glass is one rising note: under its pitch until the rays meet, on it at the lock, and still rising a little after', () => {
    expect(prismMix(0.7, 0, false).glassRate).toBeLessThan(prismMix(0.9, 0, false).glassRate)
    expect(prismMix(1, 0, false).glassRate).toBe(1)
    expect(prismMix(1, 4, false).glassRate).toBeGreaterThan(1)
    expect(prismMix(1, 8, false).glassRate).toBeCloseTo(Math.pow(2, 1 / 12), 6)
    expect(prismMix(1, 600, false).glassRate).toBeCloseTo(Math.pow(2, 1 / 12), 6)
  })
})

describe('one hold as a graph', () => {
  it('the chord is strummed from the red ray up, under the chimes; the glass, the hum and the arc wait, silent, looping inside their files', () => {
    const ac = fakeContext(), bufs = allBuffers()
    buildPrismVoice(ac as unknown as AudioContext, bufs, ac.destination as AudioNode, 5)
    const a = playing(ac, bufs.bowlA), b = playing(ac, bufs.bowlB)
    expect(a).toHaveLength(3); expect(b).toHaveLength(2)
    const bowls = [...b, ...a]
    expect(bowls.map((n) => n.playbackRate && (n.playbackRate as { value: number }).value)).toEqual(PRISM_NOTES.map((n) => n.open))
    // Red (the last, outboard) first, violet last, a strum apart.
    expect(bowls.map((n) => +(startOf(n)[0] - 5).toFixed(4))).toEqual([4, 3, 2, 1, 0].map((i) => +(i * PRISM_STRUM_S).toFixed(4)))
    expect(playing(ac, bufs.chimes)).toHaveLength(1)
    for (const k of ['glass', 'hum', 'arc'] as const) {
      const [n] = playing(ac, bufs[k])
      expect(n.loop).toBe(true)
      expect(n.loopStart).toBe(LOOP_PAD_S)
      expect(startOf(n)).toEqual([5, LOOP_PAD_S])
      expect(outOf(n).value).toBe(0)
    }
  })

  it('held, the notes slide and the lock brings the glass; a ray landing brings the arc, and it goes when the ray leaves', () => {
    const ac = fakeContext(), bufs = allBuffers()
    const v = buildPrismVoice(ac as unknown as AudioContext, bufs, ac.destination as AudioNode, 0)
    const bowls = [...playing(ac, bufs.bowlB), ...playing(ac, bufs.bowlA)]
    v.set(0.5, 0, false, 1.5)
    bowls.forEach((n, i) => expect(rateOf(n)).toBeCloseTo(prismRate(i, 0.5), 9))
    expect(outOf(playing(ac, bufs.glass)[0]).target).toBe(0)
    v.set(1, 0.5, true, 3.5)
    bowls.forEach((n, i) => expect(rateOf(n)).toBeCloseTo(PRISM_NOTES[i].lock, 9))
    expect(outOf(playing(ac, bufs.glass)[0]).target).toBeGreaterThan(0)
    expect(outOf(playing(ac, bufs.hum)[0]).target).toBeGreaterThan(0)
    expect(outOf(playing(ac, bufs.arc)[0]).target).toBeGreaterThan(0)
    v.set(1, 1, false, 4)
    expect(outOf(playing(ac, bufs.arc)[0]).target).toBe(0)
  })

  it('each pulse strikes one of the five again at where it has slid to, from the red up, and lets go of its nodes when it ends', () => {
    const ac = fakeContext(), bufs = allBuffers()
    const v = buildPrismVoice(ac as unknown as AudioContext, bufs, ac.destination as AudioNode, 0)
    const before = sourcesOf(ac).length
    for (let n = 0; n < 5; n++) v.pulse(0.3, n, 0.25 * (n + 1))
    const pulses = sourcesOf(ac).slice(before)
    expect(pulses).toHaveLength(5)
    expect(pulses.map((p) => (p.playbackRate as { value: number }).value)).toEqual([4, 3, 2, 1, 0].map((i) => prismRate(i, 0.3)))
    for (const p of pulses) { p.onended?.(); expect(p.disconnected).toBe(true) }
  })

  it('a tap is its chord alone, ringing out; a hold lets go with the glass chime; then nothing is left', () => {
    const tapAc = fakeContext(), tapBufs = allBuffers()
    const tap = buildPrismVoice(tapAc as unknown as AudioContext, tapBufs, tapAc.destination as AudioNode, 0)
    const ring = tap.release(prismClosed(0.1), 0.1, 0.1)
    expect(playing(tapAc, tapBufs.release)).toHaveLength(0)
    const ac = fakeContext(), bufs = allBuffers()
    const v = buildPrismVoice(ac as unknown as AudioContext, bufs, ac.destination as AudioNode, 0)
    v.set(1, 1, true, 4)
    const tail = v.release(1, 4, 4)
    expect(playing(ac, bufs.release)).toHaveLength(1)
    expect(ring).toBeGreaterThan(tail)
    for (const k of ['glass', 'hum', 'arc'] as const) expect(outOf(playing(ac, bufs[k])[0]).target).toBe(0)
    // Let go, it answers no more; let go twice, nothing more.
    v.set(0, 0, true, 5); v.pulse(0, 0, 5)
    expect(v.release(1, 4, 5)).toBe(0)
    expect(playing(ac, bufs.release)).toHaveLength(1)
    v.stop()
    expect(sourcesOf(ac).every((n) => n.stoppedAt)).toBe(true)
    expect(ac.made.filter((n) => n.kind === 'gain').every((n) => n.disconnected)).toBe(true)
  })

  it('a part whose file has not come is left out', () => {
    const ac = fakeContext()
    const v = buildPrismVoice(ac as unknown as AudioContext, { bowlA: buf(8) }, ac.destination as AudioNode, 0)
    expect(sourcesOf(ac)).toHaveLength(3)
    expect(() => { v.set(1, 2, true, 3); v.pulse(1, 0, 3); v.pulse(1, 1, 3.2); v.release(1, 3, 3.5); v.stop() }).not.toThrow()
  })
})

describe('the laser in the app', () => {
  let ac: FakeContext
  let fetched: string[]
  const settle = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve() }

  beforeEach(() => {
    vi.useFakeTimers()
    ac = fakeContext()
    ;(ac as unknown as { decodeAudioData: unknown }).decodeAudioData = (_b: ArrayBuffer, ok: (b: AudioBuffer) => void) => { ok(buf(8)) }
    audio.ctx = ac; audio.allowed = true
    fetched = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { fetched.push(url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) } }))
    resetPrismFxForTest()
  })
  afterEach(() => { resetPrismSoundForTest(); vi.useRealTimers(); vi.unstubAllGlobals(); resetPrismFxForTest() })

  /** The files are asked for by the first hold, which is silent; from then on they are there. */
  const primed = async (): Promise<void> => { prismHold(true); prismHold(false); await settle() }

  it('until its files have come a hold is silent and asks for them; then it sounds', async () => {
    prismHold(true)
    expect(sourcesOf(ac)).toHaveLength(0)
    expect(fetched.sort()).toEqual(Object.values(PRISM_FILES).map((f) => `/audio/triarch/${f}`).sort())
    prismHold(false)
    await settle()
    prismHold(true)
    expect(sourcesOf(ac)).toHaveLength(5 + 1 + 3)
    // Held already: a second call starts nothing more.
    prismHold(true)
    expect(sourcesOf(ac)).toHaveLength(9)
  })

  it('it follows the hold: what the firing writes is what is heard', async () => {
    await primed()
    prismFx.held = true; prismFx.t = 0
    prismHold(true)
    const bowls = sourcesOf(ac).slice(0, 5)
    prismFx.t = 1.5
    vi.advanceTimersByTime(50)
    bowls.forEach((n, i) => expect(rateOf(n)).toBeCloseTo(prismRate(i, prismClosed(1.5)), 9))
    const arc = sourcesOf(ac)[8]
    prismFx.t = 3.4; prismFx.hitAt = performance.now()
    prismSoundTick()
    bowls.forEach((n, i) => expect(rateOf(n)).toBeCloseTo(PRISM_NOTES[i].lock, 9))
    expect(outOf(arc).target).toBeGreaterThan(0)
    // The ray has left whatever it was on.
    prismFx.hitAt = performance.now() - 1000
    prismSoundTick()
    expect(outOf(arc).target).toBe(0)
  })

  it('the first pulse is the chord itself; the ones after strike again; let go (the firing has already set its clock back) it still knows how long it was held', async () => {
    await primed()
    prismFx.held = true
    prismHold(true)
    prismPulseSound(0)
    expect(sourcesOf(ac)).toHaveLength(9)
    prismPulseSound(0.25); prismPulseSound(0.5)
    expect(sourcesOf(ac)).toHaveLength(11)
    prismFx.held = false; prismFx.t = 0
    prismHold(false)
    // Held half a second: the glass chime.
    expect(sourcesOf(ac)).toHaveLength(12)
    expect(PRISM_TAP_S).toBeLessThan(0.5)
  })

  it('a tap leaves its chord ringing and then nothing: no node, no timer', async () => {
    await primed()
    prismHold(true)
    prismPulseSound(0)
    prismHold(false)
    expect(sourcesOf(ac)).toHaveLength(9)
    expect(sourcesOf(ac).some((n) => !n.stoppedAt)).toBe(false)
    vi.advanceTimersByTime(3000)
    expect(ac.made.filter((n) => n.kind === 'gain').every((n) => n.disconnected)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('taps as fast as they come never pile up: at most four still ringing', async () => {
    await primed()
    for (let i = 0; i < 12; i++) { prismHold(true); prismHold(false) }
    const voices = sourcesOf(ac).length / 9
    expect(voices).toBe(12)
    // The eight before them were cut at once: only four are still waiting to end.
    expect(vi.getTimerCount()).toBe(4)
  })

  it('Sound effects off, or the page put away: nothing starts, and a hold going is let go', async () => {
    await primed()
    audio.allowed = false
    prismHold(true)
    expect(sourcesOf(ac)).toHaveLength(0)
    audio.allowed = true
    prismFx.held = true
    prismHold(true)
    expect(sourcesOf(ac)).toHaveLength(9)
    audio.allowed = false
    vi.advanceTimersByTime(50)
    prismPulseSound(1)
    expect(sourcesOf(ac)).toHaveLength(9)
    ;(ac as { state: string }).state = 'suspended'
    audio.allowed = true
    prismHold(true)
    expect(sourcesOf(ac)).toHaveLength(9)
  })
})
