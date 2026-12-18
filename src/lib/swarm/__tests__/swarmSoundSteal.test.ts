/**
 * swarmSoundSteal.test.ts - with Sound effects on, the swarm pod's voices keep
 * their caps through a barrage: a new hiss or impact past the cap takes the
 * oldest voice, and the oldest's stop never frees the voice the new one holds
 * (review of #1301).
 */

import { describe, expect, it, vi } from 'vitest'

/** Enough of an AudioContext for the swarm's sounds: every node connects, every param takes a value, sources end on stop. */
function fakeContext(): unknown {
  const param = (): unknown => ({ setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {}, cancelScheduledValues: () => {}, setTargetAtTime: () => {} })
  const node = (): Record<string, unknown> => ({ connect: () => {}, disconnect: () => {} })
  const source = (): Record<string, unknown> => {
    const s: Record<string, unknown> = { ...node(), playbackRate: param(), frequency: param(), detune: param(), start: () => {}, onended: null }
    s.stop = () => { const f = s.onended as (() => void) | null; s.onended = null; f?.() }
    return s
  }
  return {
    state: 'running', currentTime: 0, sampleRate: 8000, destination: node(),
    createGain: () => ({ ...node(), gain: param() }),
    createStereoPanner: () => ({ ...node(), pan: param() }),
    createBiquadFilter: () => ({ ...node(), type: 'lowpass', Q: param(), frequency: param(), gain: param() }),
    createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: source,
    createOscillator: () => ({ ...source(), type: 'sine' }),
    resume: () => Promise.resolve(),
  }
}

const ac = vi.hoisted(() => ({ ctx: null as unknown }))
vi.mock('../../audioContext', () => ({ audioContext: () => ac.ctx }))
vi.mock('../../sfx', () => ({ sfxAllowed: () => true }))
vi.mock('../../blueprint/smashSound', () => ({ preloadSmashSounds: () => {}, smashBuffersNow: () => ({}), smashOut: () => ({ connect: () => {} }) }))

import { FLIGHT_VOICES, IMPACT_GAP_S, IMPACT_VOICES, LAUNCH_VOICES, flight, flightPool, impact, impactPool, launch, launchPool, SPIN_LATE_FADE_S, spinStart, spinStop } from '../swarmSound'

describe('the swarm pod\'s voices, sounding', () => {
  it('a barrage of hisses holds at FLIGHT_VOICES: each stolen voice stays held by the new hiss', () => {
    ac.ctx = fakeContext()
    for (let i = 0; i < FLIGHT_VOICES * 4; i++) {
      flight(i % 2 ? 1 : -1, 0, 1)
      expect(flightPool.active).toBe(Math.min(i + 1, FLIGHT_VOICES))
    }
  })

  it('a run of impacts holds at IMPACT_VOICES the same way', () => {
    const c = fakeContext() as { currentTime: number }
    ac.ctx = c
    for (let i = 0; i < IMPACT_VOICES * 4; i++) {
      c.currentTime += IMPACT_GAP_S + 0.01
      impact(i % 3 === 0, 0)
      expect(impactPool.active).toBe(Math.min(i + 1, IMPACT_VOICES))
    }
  })

  it('strikes closer together than IMPACT_GAP_S sound once: the rest are left to the flashes', () => {
    const c = fakeContext() as { currentTime: number }
    ac.ctx = c
    c.currentTime = 100
    const before = impactPool.active
    impact(false, 0)
    const one = impactPool.active
    for (let i = 0; i < 5; i++) { c.currentTime += 0.01; impact(false, 0) }
    expect(impactPool.active).toBe(one)
    expect(one).toBeLessThanOrEqual(Math.max(before, IMPACT_VOICES))
  })

  it('twenty launches a second hold at LAUNCH_VOICES thumps', () => {
    ac.ctx = fakeContext()
    for (let i = 0; i < 40; i++) {
      launch(i % 2 ? 1 : -1)
      expect(launchPool.active).toBe(Math.min(i + 1, LAUNCH_VOICES))
    }
  })

  it('the first launch and strike after a quiet spell (interrupted, iOS Safari) wait for the context and sound once it runs', async () => {
    const c = fakeContext() as { state: string; currentTime: number; resume: () => Promise<void>; createOscillator: () => unknown }
    let letOut = (): void => {}
    c.state = 'interrupted'
    c.currentTime = 500
    c.resume = vi.fn(() => new Promise<void>((r) => { letOut = () => { c.state = 'running'; r() } }))
    let tones = 0
    const make = c.createOscillator
    c.createOscillator = () => { tones++; return make() }
    ac.ctx = c
    launch(1)
    impact(false, 0)
    expect(c.resume).toHaveBeenCalled()
    expect(tones).toBe(0)
    letOut()
    await vi.waitFor(() => expect(tones).toBe(2))
  })

  type Call = [string, number, number]
  /** A context held back until `letOut`, on a performance clock the test moves: it counts the oscillators made, and keeps
   * every value each oscillator's frequency and each gain's level is set to, with its time. */
  function heldBack(): { c: { currentTime: number }; tones: () => number; letOut: () => void; clock: { ms: number }; freqs: Call[][]; gains: Call[][] } {
    const c = fakeContext() as { state: string; currentTime: number; resume: () => Promise<void>; createOscillator: () => Record<string, unknown>; createGain: () => Record<string, unknown> }
    const clock = { ms: 10_000 }
    vi.spyOn(performance, 'now').mockImplementation(() => clock.ms)
    let answer = (): void => {}
    c.state = 'interrupted'
    c.currentTime = 900
    c.resume = () => new Promise<void>((r) => { answer = () => { c.state = 'running'; r() } })
    const freqs: Call[][] = [], gains: Call[][] = []
    const recording = (calls: Call[]): unknown => ({
      setValueAtTime: (v: number, t: number) => { calls.push(['set', v, t]) },
      exponentialRampToValueAtTime: (v: number, t: number) => { calls.push(['ramp', v, t]) },
      linearRampToValueAtTime: (v: number, t: number) => { calls.push(['line', v, t]) },
      cancelScheduledValues: () => {}, setTargetAtTime: () => {}, value: 0.5,
    })
    const makeOsc = c.createOscillator, makeGain = c.createGain
    c.createOscillator = () => { const calls: Call[] = []; freqs.push(calls); return { ...makeOsc(), frequency: recording(calls) } }
    c.createGain = () => { const calls: Call[] = []; gains.push(calls); return { ...makeGain(), gain: recording(calls) } }
    ac.ctx = c
    return { c, tones: () => freqs.length, letOut: () => answer(), clock, freqs, gains }
  }

  it('strikes waiting for the context keep the impact gap: closer than IMPACT_GAP_S sound once, one after it sounds', async () => {
    const h = heldBack()
    impact(false, 0)
    h.clock.ms += 40
    impact(false, 0) // inside the gap: left to the flashes
    h.clock.ms += 110
    impact(false, 0) // past it
    h.clock.ms += 100
    h.letOut()
    await vi.waitFor(() => expect(h.tones()).toBe(2))
    await Promise.resolve()
    expect(h.tones()).toBe(2)
    vi.restoreAllMocks()
  })

  it('a spin-up stopped while it waited for the context never starts', async () => {
    const h = heldBack()
    spinStart(1500, null)
    h.clock.ms += 50
    spinStop(true)
    h.clock.ms += 100
    h.letOut()
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    expect(h.tones()).toBe(0)
    vi.restoreAllMocks()
  })

  it('a spin-up that waited climbs from when the hold began, not from when sound came back, and ends with the salvo', async () => {
    const h = heldBack()
    spinStart(1500, null)
    h.clock.ms += 250
    h.letOut()
    await vi.waitFor(() => expect(h.tones()).toBe(3))
    // The context's clock reads 900 as sound comes back, 0.25 s after the hold began: the climb is laid from 899.75.
    for (const f of h.freqs) {
      expect(f[0][0]).toBe('set')
      expect(f[0][2]).toBeCloseTo(899.75)
      expect(f[1][0]).toBe('ramp')
      expect(f[1][2]).toBeCloseTo(899.75 + 1.5)
    }
    // Under SPIN_LATE_S late: no fade-in on its bus, just its level.
    expect(h.gains[0]).toEqual([['set', 0.5, 900]])
    spinStop(false)
    vi.restoreAllMocks()
  })

  it('a spin-up more than SPIN_LATE_S late comes in over a short fade, not at once mid-climb', async () => {
    const h = heldBack()
    spinStart(1500, null)
    h.clock.ms += 350
    h.letOut()
    await vi.waitFor(() => expect(h.tones()).toBe(3))
    expect(h.freqs[0][0][2]).toBeCloseTo(899.65)
    const busGain = h.gains[0]
    expect(busGain).toContainEqual(['set', 0.0001, 900])
    const ramp = busGain.find((g) => g[0] === 'ramp')!
    expect(ramp[1]).toBe(0.5)
    expect(ramp[2]).toBeCloseTo(900 + SPIN_LATE_FADE_S)
    spinStop(false)
    vi.restoreAllMocks()
  })

  it('a spin-up waits as long as its hold: woken 600 ms late (past the one-shot cap) it still climbs, from when the hold began', async () => {
    const h = heldBack()
    spinStart(1500, null)
    h.clock.ms += 600
    h.letOut()
    await vi.waitFor(() => expect(h.tones()).toBe(3))
    expect(h.freqs[0][0][2]).toBeCloseTo(899.4)
    spinStop(false)
    vi.restoreAllMocks()
  })
})
