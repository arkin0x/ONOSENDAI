/**
 * refuelSound.test.ts: the sound of a Glowcore going into the tank (lib/ships/sound/ratchet.ts, shipVoice.ts refuel,
 * shipSound.ts): the mechanism at the tap, steel and never a note, a little different each time, and the lock only once the core is in, from
 * the voice that began it and never long after; the last one's steam let go when another starts; nothing with the sound
 * off, nobody seated or the clock held; nothing left after it or after stop(). How it
 * sounds is measured by scripts/ship-refuel-sound.mjs, not here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeContext, type FakeContext, type FakeNode } from './fakeAudio'

const audio = vi.hoisted(() => ({ ctx: null as unknown }))
vi.mock('../../../audioContext', () => ({ audioContext: () => audio.ctx, wantSound: () => undefined }))
vi.mock('../../../audioWake', () => ({ wakeAudio: () => undefined }))

import { coreIn } from '../coreIn'
import { FIRST_SHIP_VOICE } from '../firstShipVoice'
import { lockSamples, motionOf, motionSamples, type Mechanism } from '../ratchet'
import { SAILFIN_VOICE } from '../sailfinVoice'
import { makeShipSound } from '../shipSound'
import { LOCK_LATE, buildShipVoice, type ShipVoiceDef, type VoiceInput } from '../shipVoice'
import { makeShipFlightState } from '../../look/shipFlightState'
import { useSoundMutes } from '../../../../store/useSoundMutes'
import { forgetSfxSwitch, setSfxOn } from '../../../../store/sfxSwitch'

const rest: VoiceInput = { speed: 0, asked: 0, burn: 0, turn: 0, strain: 0, strafe: 0, lift: 0 }
const chance = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

describe('the metal', () => {
  const KINDS: Mechanism[] = ['strap']
  /** How loud `y` is at `hz` in the `seconds` from `at`, in dB. */
  const at = (y: Float32Array, rate: number, from: number, seconds: number, hz: number): number => {
    const n = Math.round(seconds * rate), a = Math.round(from * rate)
    let c = 0, s = 0
    for (let i = 0; i < n && a + i < y.length; i++) { const v = y[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n)), p = (2 * Math.PI * hz * i) / rate; c += v * Math.cos(p); s += v * Math.sin(p) }
    return 10 * Math.log10((c * c + s * s) / (n * n) + 1e-14)
  }
  const scan = (y: Float32Array, rate: number, from: number, seconds: number, lo: number, hi: number, step: number): number[] => { const out: number[] = []; for (let hz = lo; hz < hi; hz *= step) out.push(at(y, rate, from, seconds, hz)); return out }

  it('answers the finger, and locks when it always did, whatever the chance', () => {
    for (const kind of KINDS) for (let seed = 1; seed <= 300; seed++) {
      const m = motionOf(kind, chance(seed * 7919))
      expect(m.clicks[0].at).toBeLessThan(0.01)
      expect(m.lock).toBeGreaterThan(0.25); expect(m.lock).toBeLessThan(0.43)
      expect(m.lock - m.clicks[m.clicks.length - 1].at).toBeGreaterThan(0.09)
    }
  })
  it('the strap slows as it tightens', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const m = motionOf('strap', chance(seed * 7919)), gaps = m.clicks.slice(1).map((c, i) => c.at - m.clicks[i].at)
      expect(gaps[1]).toBeGreaterThan(gaps[0]); expect(gaps[2]).toBeGreaterThan(gaps[1])
    }
  })
  it('begins and ends at nothing and is all numbers, on any sample rate', () => {
    for (const kind of KINDS) for (const rate of [8000, 44100, 96000]) {
      const m = motionOf(kind, chance(5))
      for (const y of [motionSamples(rate, m, chance(5)), lockSamples(rate, m, chance(5))]) {
        expect(y.every((v) => Number.isFinite(v))).toBe(true)
        expect(y[0]).toBe(0)
        expect(Math.abs(y[y.length - 1])).toBeLessThan(0.01)
      }
    }
  })
  it("rings no note (owner, 2026-12-22: \"it sounds like a xylophone\"): every click is 30 dB down in 60 ms, and nothing in it stands out as a pitch does", () => {
    const rate = 24000
    // What the measure says of a struck note, for scale.
    const note = Float32Array.from({ length: 0.08 * rate }, (_, i) => Math.sin((2 * Math.PI * 1130 * i) / rate) * Math.exp(-i / rate / 0.016))
    const stands = (y: Float32Array): number => { const s = scan(y, rate, 0, 0.05, 700, 5000, 1.015), top = Math.max(...s); return top - [...s].sort((a, b) => a - b)[s.length >> 1] }
    expect(stands(note)).toBeGreaterThan(40)
    for (const kind of KINDS) for (const seed of [3, 11, 29]) {
      const m = motionOf(kind, chance(seed))
      const clicks = m.clicks.map((c, i) => motionSamples(rate, { ...m, clicks: [{ ...c, at: 0 }], drags: [], lock: 0.2 }, chance(seed + i)))
      for (const y of [...clicks, lockSamples(rate, m, chance(seed))]) {
        expect(stands(y)).toBeLessThan(28)
        expect(Math.max(...scan(y, rate, 0.06, 0.02, 90, 5000, 1.03))).toBeLessThan(Math.max(...scan(y, rate, 0, 0.02, 90, 5000, 1.03)) - 30)
      }
    }
  }, 20_000)
})

describe('a refuel in the voice', () => {
  const make = (def: ShipVoiceDef = SAILFIN_VOICE) => { const ac = fakeContext(); const v = buildShipVoice(ac as unknown as BaseAudioContext, def, ac.destination as AudioNode); return { ac, v } }
  /** The metal of each refuel, in turn: the mechanism, then the lock. */
  const metals = (ac: FakeContext): FakeNode[] => ac.made.filter((n) => n.kind === 'source' && n.loop === false)
  const over = (ac: FakeContext, from: number): void => { for (const n of ac.made.slice(from)) n.onended?.() }

  it('is the ratchet at once, and the lock once the core is in, never before the teeth are done', () => {
    const { ac, v } = make()
    const graph = v.nodeCount()
    v.enter(); v.input(rest); over(ac, graph)
    const from = ac.made.length, core = v.refuel(undefined, 1)!
    const [teeth] = metals(ac)
    expect(metals(ac).length).toBe(1)
    expect(teeth.start).toHaveBeenCalledWith(ac.currentTime)
    // Stored in 20 ms: the lock keeps its place after the last tooth. Told once, whatever is said after.
    const tap = ac.currentTime
    ac.currentTime += 0.02
    core.seated(); core.seated(); core.failed()
    expect(metals(ac).length).toBe(2)
    const at = (metals(ac)[1].start as ReturnType<typeof vi.fn>).mock.calls[0][0] as number
    expect(at).toBeGreaterThan(tap + 0.25); expect(at).toBeLessThan(tap + 0.43)
    expect(ac.made.length - from).toBeLessThanOrEqual(24)
    over(ac, from)
    expect(v.nodeCount()).toBe(graph)
  })
  it('stored later than the teeth, the lock follows at once; far too late, or never, there is none and nothing waits', () => {
    const { ac, v } = make()
    const graph = v.nodeCount()
    v.enter(); v.input(rest); over(ac, graph)
    const from = ac.made.length, core = v.refuel()!
    ac.currentTime += 0.9
    core.seated()
    expect(metals(ac)[1].start).toHaveBeenCalledWith(ac.currentTime)
    const late = v.refuel()!
    v.refuel()
    over(ac, from)
    // The ratchets have ended by themselves: not a node is held for an answer.
    expect(v.nodeCount()).toBe(graph)
    ac.currentTime += LOCK_LATE + 0.01
    late.seated()
    expect(metals(ac).length).toBe(4)
    expect(v.nodeCount()).toBe(graph)
  })
  it('not in after all: the ratchet is faded, not cut, and nothing follows', () => {
    const { ac, v } = make()
    v.enter(); v.input(rest)
    const from = ac.made.length, core = v.refuel()!
    const made = ac.made.length
    core.failed(); core.seated()
    expect(ac.made.length).toBe(made)
    const level = ac.made.slice(from).find((n) => n.kind === 'gain') as unknown as { gain: { target: number } }
    expect(level.gain.target).toBe(0)
    expect(metals(ac)[0].stoppedAt).toBe(false)
  })
  it('is a little different each time', () => {
    const { ac, v } = make()
    v.enter()
    v.refuel(undefined, 1); v.refuel(undefined, 2)
    const [a, b] = metals(ac).map((n) => (n.buffer as { length: number }).length)
    expect(a).not.toBe(b)
  })
  it("a second lets the first one's steam go and leaves its metal alone", () => {
    const { ac, v } = make()
    v.enter(); v.input(rest)
    const from = ac.made.length
    v.refuel(undefined, 1)!.seated()
    const first = ac.made.slice(from), gains = first.filter((n) => n.kind === 'gain') as unknown as Array<{ gain: { value: number; target: number } }>
    const was = gains.map((g) => g.gain.target)
    v.refuel(undefined, 2)
    const changed = gains.filter((g, i) => g.gain.target !== was[i])
    expect(changed.length).toBe(1)
    expect([changed[0].gain.value, changed[0].gain.target]).toEqual([1, 0])
    expect(first.some((n) => n.stoppedAt && n.loop === false)).toBe(false)
  })
  it("the waking core follows the engine's note", () => {
    const { ac, v } = make()
    v.enter(); v.input(rest)
    const from = ac.made.length
    v.refuel(undefined, 1)!.seated()
    const notes = ac.made.slice(from).filter((n) => n.kind === 'osc') as unknown as Array<{ frequency: { value: number; target: number } }>
    const slow = notes.map((n) => n.frequency.value)
    expect(slow[0]).toBeCloseTo(SAILFIN_VOICE.engineHz, 5)
    v.input({ ...rest, speed: 0.6, asked: 0.6 })
    notes.forEach((n, i) => expect(n.frequency.target / slow[i]).toBeCloseTo(1 + (SAILFIN_VOICE.engineRise - 1) * 0.6, 5))
  })
  it('stop() cuts it and nothing is left; stopped, not started, or a ship with no core to put in, it is silent', () => {
    const { ac, v } = make()
    expect(v.refuel()).toBeNull()
    v.enter(); v.refuel()!.seated()
    const open = v.refuel()!
    v.stop()
    expect(v.nodeCount()).toBe(0)
    expect(ac.made.filter((n) => !n.disconnected).length).toBe(0)
    expect(ac.made.filter((n) => n.started && !n.stoppedAt).length).toBe(0)
    const count = ac.made.length
    open.seated(); open.failed()
    expect(v.refuel()).toBeNull()
    expect(ac.made.length).toBe(count)
    const skiff = make(FIRST_SHIP_VOICE)
    skiff.v.enter()
    const made = skiff.ac.made.length
    expect(skiff.v.refuel()).toBeNull()
    expect(skiff.ac.made.length).toBe(made)
  })
})

describe('a refuel in the app', () => {
  let ac: FakeContext
  const flying = () => { const s = makeShipFlightState(36); s.seated = true; return s }
  const heard = (): number => ac.made.filter((n) => n.kind === 'source' && n.loop === false).length
  beforeEach(() => { vi.useFakeTimers(); ac = fakeContext(); audio.ctx = ac; useSoundMutes.setState({ master: false, ready: true }); forgetSfxSwitch(); setSfxOn(true) })
  afterEach(() => { vi.useRealTimers(); setSfxOn(true); useSoundMutes.setState({ master: false }) })

  it('is asked of the voice in the seat, and of nobody once they get out', () => {
    expect(coreIn.start).toBeNull()
    const s = makeShipSound(SAILFIN_VOICE)
    s.enter(flying())
    coreIn.start!()!.seated()
    expect(heard()).toBe(2)
    s.exit()
    expect(coreIn.start!()).toBeNull()
    vi.advanceTimersByTime(2000)
    expect(coreIn.start).toBeNull()
    // Another ship's voice let go late does not take the seat's from it.
    const other = makeShipSound(SAILFIN_VOICE)
    s.enter(flying()); other.enter(flying())
    s.dispose()
    coreIn.start!()
    expect(heard()).toBe(3)
    other.dispose()
    expect(coreIn.start).toBeNull()
  })
  it('the lock is only ever of the voice that began it: out, or sat down again, before the core is in, there is none', () => {
    const s = makeShipSound(SAILFIN_VOICE)
    s.enter(flying())
    const out = coreIn.start!()!
    s.exit(); out.seated()
    expect(heard()).toBe(1)
    s.enter(flying())
    const again = coreIn.start!()!
    s.dispose(); s.enter(flying())
    again.seated()
    expect(heard()).toBe(2)
    s.dispose()
  })
  it('is silent with Sound effects off, with MUTE ALL, and while the browser holds the sound back, at the tap and at the lock', () => {
    const s = makeShipSound(SAILFIN_VOICE)
    s.enter(flying())
    const quiet: Array<[() => void, () => void]> = [
      [() => setSfxOn(false), () => setSfxOn(true)],
      [() => useSoundMutes.setState({ master: true }), () => useSoundMutes.setState({ master: false })],
      [() => { ac.state = 'interrupted' }, () => { ac.state = 'running' }],
    ]
    quiet.forEach(([off, on], i) => {
      off(); expect(coreIn.start!()).toBeNull(); on()
      const core = coreIn.start!()!
      off(); core.seated(); on()
      expect(heard()).toBe(i + 1)
    })
    s.dispose()
  })
  it('a hidden tab: none at the tap, no lock for one under way, and the whole voice it sounds through is shut; shown again, the next one sounds', () => {
    const page = { visibilityState: 'visible', heard: new Set<() => void>(), addEventListener(_k: string, f: () => void) { this.heard.add(f) }, removeEventListener(_k: string, f: () => void) { this.heard.delete(f) } }
    vi.stubGlobal('document', page)
    const show = (v: 'visible' | 'hidden'): void => { page.visibilityState = v; for (const f of [...page.heard]) f() }
    try {
      const s = makeShipSound(SAILFIN_VOICE)
      s.enter(flying())
      const core = coreIn.start!()!
      expect(heard()).toBe(1)
      show('hidden')
      // The ship's sound is shut as one (the engine with it), and the refuel under way gets no lock.
      expect((ac.made[0] as unknown as { gain: { target: number } }).gain.target).toBe(0)
      core.seated()
      expect(heard()).toBe(1)
      expect(coreIn.start!()).toBeNull()
      show('visible')
      coreIn.start!()!.seated()
      expect(heard()).toBe(3)
      s.dispose()
    } finally { vi.unstubAllGlobals() }
  })
  it('a sound that breaks never stops a refuel', () => {
    const s = makeShipSound(SAILFIN_VOICE)
    s.enter(flying())
    const make = ac.createBuffer
    ac.createBuffer = () => { throw new Error('no room') }
    expect(coreIn.start!()).toBeNull()
    ac.createBuffer = make
    const core = coreIn.start!()!
    ac.createBuffer = () => { throw new Error('no room') }
    expect(() => core.seated()).not.toThrow()
    s.dispose()
  })
})
