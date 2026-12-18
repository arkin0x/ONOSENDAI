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

import { FLIGHT_VOICES, IMPACT_GAP_S, IMPACT_VOICES, LAUNCH_VOICES, flight, flightPool, impact, impactPool, launch, launchPool, spinStart, spinStop } from '../swarmSound'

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

  /** A context held back until `letOut`, counting the oscillators made, on a performance clock the test moves. */
  function heldBack(): { c: { currentTime: number }; tones: () => number; letOut: () => void; clock: { ms: number } } {
    const c = fakeContext() as { state: string; currentTime: number; resume: () => Promise<void>; createOscillator: () => unknown }
    const clock = { ms: 10_000 }
    vi.spyOn(performance, 'now').mockImplementation(() => clock.ms)
    let answer = (): void => {}
    c.state = 'interrupted'
    c.currentTime = 900
    c.resume = () => new Promise<void>((r) => { answer = () => { c.state = 'running'; r() } })
    let n = 0
    const make = c.createOscillator
    c.createOscillator = () => { n++; return make() }
    ac.ctx = c
    return { c, tones: () => n, letOut: () => answer(), clock }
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

  it('a spin-up that waited starts, laid out from when the hold began', async () => {
    const h = heldBack()
    spinStart(1500, null)
    h.clock.ms += 250
    h.letOut()
    await vi.waitFor(() => expect(h.tones()).toBe(3))
    spinStop(false)
    vi.restoreAllMocks()
  })
})
