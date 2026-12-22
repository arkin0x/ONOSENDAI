/**
 * refuelSound.test.ts: the sound of a Glowcore going into the tank (lib/ships/sound/ratchet.ts, shipVoice.ts refuel,
 * shipSound.ts): a hand's ratchet at the tap, a little different each time, and the lock only once the core is in, from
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
import { lockSamples, ratchetTimes, teethSamples } from '../ratchet'
import { SAILFIN_VOICE } from '../sailfinVoice'
import { makeShipSound } from '../shipSound'
import { LOCK_LATE, buildShipVoice, type ShipVoiceDef, type VoiceInput } from '../shipVoice'
import { makeShipFlightState } from '../../look/shipFlightState'
import { useSoundMutes } from '../../../../store/useSoundMutes'
import { forgetSfxSwitch, setSfxOn } from '../../../../store/sfxSwitch'

const rest: VoiceInput = { speed: 0, asked: 0, burn: 0, turn: 0, strain: 0, strafe: 0, lift: 0 }
const chance = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

describe('the ratchet', () => {
  it('is three or four teeth, each closer than the last and never evenly, then the lock', () => {
    const counts = new Set<number>(), locks = new Set<number>()
    for (let seed = 1; seed <= 200; seed++) {
      const { teeth, lock } = ratchetTimes(chance(seed * 7919))
      counts.add(teeth.length); locks.add(lock)
      const gaps = teeth.slice(1).map((t, i) => t - teeth[i])
      for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThan(gaps[i - 1] * 0.9)
      // Every tooth is heard as one of its own, and the first answers the finger.
      expect(Math.min(...gaps)).toBeGreaterThan(0.04)
      expect(teeth[0]).toBeLessThan(0.01)
      expect(lock - teeth[teeth.length - 1]).toBeGreaterThan(0.04)
      expect(lock).toBeGreaterThan(0.2); expect(lock).toBeLessThan(0.42)
    }
    expect([...counts].sort()).toEqual([3, 4])
    expect(locks.size).toBe(200)
  })
  it('begins and ends at nothing, the lock louder than any tooth, on any sample rate', () => {
    for (const rate of [8000, 44100, 48000, 96000]) {
      const teeth = teethSamples(rate, ratchetTimes(chance(5)), chance(5)), lock = lockSamples(rate, chance(5))
      // Its loudest hundredth of a second: one sample's height is chance.
      const most = (y: Float32Array): number => { const n = Math.round(rate / 100); let m = 0; for (let i = 0; i + n <= y.length; i += n >> 2) m = Math.max(m, Math.sqrt(y.subarray(i, i + n).reduce((e, v) => e + v * v, 0) / n)); return m }
      for (const y of [teeth, lock]) {
        expect(y.every((v) => Number.isFinite(v))).toBe(true)
        expect(y[0]).toBe(0)
        expect(Math.abs(y[y.length - 1])).toBeLessThan(1e-4)
      }
      expect(most(lock)).toBeGreaterThan(most(teeth) * 1.2)
    }
  })
})

describe('a refuel in the voice', () => {
  const make = (def: ShipVoiceDef = SAILFIN_VOICE) => { const ac = fakeContext(); const v = buildShipVoice(ac as unknown as BaseAudioContext, def, ac.destination as AudioNode); return { ac, v } }
  /** The metal of each refuel, in turn: its teeth, then its lock. */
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
    expect(at).toBeGreaterThan(tap + 0.2); expect(at).toBeLessThan(tap + 0.42)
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
