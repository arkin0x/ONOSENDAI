/**
 * shipSound.test.ts: the ship's sound in the app (lib/ships/sound/shipSound.ts) obeys the switches every game sound
 * obeys (Sound effects, MUTE ALL, TV, a hidden page), sends the flight again when the browser lets sound back out,
 * and leaves no node and no listener behind after exit or dispose. The context is a recording fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeContext, type FakeContext } from './fakeAudio'

const audio = vi.hoisted(() => ({ ctx: null as unknown, wanted: 0, woken: 0 }))
vi.mock('../../../audioContext', () => ({ audioContext: () => audio.ctx, wantSound: () => { audio.wanted++ } }))
vi.mock('../../../audioWake', () => ({ wakeAudio: () => { audio.woken++ } }))

import { PARKED_LEVEL, makeShipSound, shipSoundAllowed, voiceInputOf } from '../shipSound'
import { makeShipFlightState } from '../../look/shipFlightState'
import { setBroadcastForTest } from '../../../tv/broadcast'
import { setTvOn } from '../../../../store/tvOn'
import { useSoundMutes } from '../../../../store/useSoundMutes'
import { forgetSfxSwitch, setSfxOn } from '../../../../store/sfxSwitch'

let ac: FakeContext
const gateOf = (): { target: number } => (ac.made[0] as unknown as { gain: { target: number } }).gain
const flying = () => { const s = makeShipFlightState(40); s.seated = true; s.speed = 20; s.speedAsked = 25; return s }

beforeEach(() => {
  vi.useFakeTimers()
  ac = fakeContext()
  audio.ctx = ac; audio.wanted = 0; audio.woken = 0
  useSoundMutes.setState({ master: false, ready: true })
  setTvOn(false); setBroadcastForTest(false); forgetSfxSwitch(); setSfxOn(true)
})
afterEach(() => { vi.useRealTimers(); setSfxOn(true); useSoundMutes.setState({ master: false }) })

describe('the ship sound', () => {
  it('asks for sound and comes up when someone gets in', () => {
    const s = makeShipSound()
    expect(s.nodeCount()).toBe(0)
    s.enter(flying())
    expect(audio.wanted).toBe(1)
    expect(audio.woken).toBeGreaterThanOrEqual(1)
    expect(gateOf().target).toBe(1)
    expect(s.nodeCount()).toBeGreaterThan(40)
    expect(s.nodeCount()).toBeLessThanOrEqual(70)
    s.dispose()
  })
  it('obeys Sound effects, MUTE ALL and TV, mid-flight too', () => {
    setSfxOn(false)
    expect(shipSoundAllowed()).toBe(false)
    const s = makeShipSound()
    s.enter(flying())
    expect(gateOf().target).toBe(0)
    setSfxOn(true)
    vi.advanceTimersByTime(250); s.update(flying())
    expect(gateOf().target).toBe(1)
    useSoundMutes.setState({ master: true })
    vi.advanceTimersByTime(250); s.update(flying())
    expect(gateOf().target).toBe(0)
    useSoundMutes.setState({ master: false }); setTvOn(true)
    vi.advanceTimersByTime(250); s.update(flying())
    expect(gateOf().target).toBe(0)
    setTvOn(false); setBroadcastForTest(true)
    expect(shipSoundAllowed()).toBe(false)
    s.dispose()
  })
  it('sends the flight again when the browser lets sound back out', () => {
    const s = makeShipSound()
    s.enter(flying())
    const osc = ac.made.find((n) => n.kind === 'osc') as unknown as { frequency: { sets: number } }
    ac.state = 'interrupted'
    vi.advanceTimersByTime(100); s.update(flying())
    const held = osc.frequency.sets
    vi.advanceTimersByTime(100); s.update(flying())
    expect(osc.frequency.sets).toBe(held)
    ac.state = 'running'; ac.emit('statechange')
    expect(osc.frequency.sets).toBeGreaterThan(held)
    s.dispose()
  })
  it('leaves no node and no listener after exit', () => {
    const s = makeShipSound()
    s.enter(flying())
    expect(ac.listenerCount('statechange')).toBe(1)
    s.exit()
    expect(s.nodeCount()).toBeGreaterThan(0)
    vi.advanceTimersByTime(2000)
    expect(s.nodeCount()).toBe(0)
    expect(ac.listenerCount('statechange')).toBe(0)
    for (const n of ac.made.filter((m) => m.started && m.onended === null)) expect(n.stoppedAt).toBe(true)
    expect((ac.made[0] as { disconnected: boolean }).disconnected).toBe(true)
  })
  it('stops at once on dispose, and on exit while sound is held back', () => {
    const s = makeShipSound()
    s.enter(flying()); s.dispose()
    expect(s.nodeCount()).toBe(0)
    s.enter(flying()); ac.state = 'suspended'; s.exit()
    expect(s.nodeCount()).toBe(0)
    s.update(flying()); s.exit(); s.dispose()
  })
  it('hears a turn, a slide and a rise', () => {
    const f = flying()
    f.yawRate = 3; f.strafe = -1; f.lift = 0.5
    const v = voiceInputOf(f)
    expect(v.turn).toBe(1); expect(v.strain).toBeGreaterThan(0.5); expect(v.strafe).toBe(-1); expect(v.lift).toBe(0.5)
    expect(v.speed).toBe(0.5); expect(v.asked).toBe(0.625)
  })
})

describe("a seated ship always has its voice (owner's bug, 2026-12-22: silent after a free VIEW until a reload)", () => {
  /** The oscillators running on a context: one voice's worth after one enter, none when nothing is left. */
  const running = (c: FakeContext = ac): number => c.made.filter((n) => n.kind === 'osc' && n.started && !n.stoppedAt).length
  let one = 0
  /** Voices alive on a context, in voices. */
  const voices = (c: FakeContext = ac): number => { if (!one) one = running(c); return one ? running(c) / one : 0 }
  beforeEach(() => { one = 0 })
  const gateNow = gateOf
  it('let go by something else while seated, it comes up again by itself: one voice, round after round', () => {
    const s = makeShipSound()
    s.enter(flying())
    for (let round = 0; round < 4; round++) {
      expect(voices()).toBe(1)
      s.dispose()
      expect(s.nodeCount()).toBe(0)
      vi.advanceTimersByTime(1100)
      s.update(flying())
      expect(s.nodeCount()).toBeGreaterThan(40)
      expect(s.nodeCount()).toBeLessThanOrEqual(70)
      expect(voices()).toBe(1)
      vi.advanceTimersByTime(250); s.update(flying())
      expect(voices()).toBe(1)
    }
    s.exit(); vi.advanceTimersByTime(2000)
    expect(voices()).toBe(0)
    expect(ac.listenerCount('statechange')).toBe(0)
  })
  it('nobody seated, nothing comes up; and a ship that cannot have a voice asks once a second, no more', () => {
    const s = makeShipSound()
    const out = flying(); out.seated = false
    vi.advanceTimersByTime(5000); s.update(out)
    expect(s.nodeCount()).toBe(0)
    audio.ctx = null
    s.enter(flying())
    const asked = audio.wanted
    for (let i = 0; i < 20; i++) { vi.advanceTimersByTime(100); s.update(flying()) }
    expect(s.nodeCount()).toBe(0)
    // No context: nothing was made, and nothing is asked for more than about once a second.
    expect(audio.wanted).toBe(asked)
    audio.ctx = ac
    vi.advanceTimersByTime(1100); s.update(flying())
    expect(voices()).toBe(1)
    s.dispose()
  })
  it("the app's audio context closed or replaced: the voice moves to the one there is", () => {
    const s = makeShipSound()
    s.enter(flying())
    const next = fakeContext()
    audio.ctx = next
    vi.advanceTimersByTime(1100); s.update(flying())
    expect(voices(ac)).toBe(0)
    expect(voices(next)).toBe(1)
    next.state = 'closed'
    const third = fakeContext()
    audio.ctx = third
    vi.advanceTimersByTime(1100); s.update(flying())
    expect(voices(next)).toBe(0)
    expect(voices(third)).toBe(1)
    s.dispose()
    expect(voices(third)).toBe(0)
  })
  it('twenty times in and out, slowly and at once, leaves nothing connected and nothing sounding, for both ships', async () => {
    const { SAILFIN_VOICE } = await import('../sailfinVoice')
    const { FIRST_SHIP_VOICE } = await import('../firstShipVoice')
    for (const def of [FIRST_SHIP_VOICE, SAILFIN_VOICE]) {
      ac = fakeContext(); audio.ctx = ac
      const s = makeShipSound(def)
      for (let round = 0; round < 20; round++) {
        s.enter(flying())
        vi.advanceTimersByTime(250); s.update(flying())
        // Out and straight back in on some rounds, before the last exit has wound down.
        if (round % 4 === 1) { s.exit(); s.enter(flying()) }
        s.exit()
        vi.advanceTimersByTime(2000)
        expect(s.nodeCount()).toBe(0)
      }
      // Nothing of any of the twenty voices is left on the context: not a node connected, not a source running.
      expect(ac.made.filter((n) => !n.disconnected).length).toBe(0)
      expect(ac.made.filter((n) => n.started && !n.stoppedAt).length).toBe(0)
      expect(ac.listenerCount('statechange')).toBe(0)
    }
  })
  it('parked it idles quietly, obeys the sound switch and a hidden tab, and comes back full at the controls', () => {
    // The tests run without a browser: a page that can be hidden and shown.
    const page = { visibilityState: 'visible', heard: new Set<() => void>(), addEventListener(_k: string, f: () => void) { this.heard.add(f) }, removeEventListener(_k: string, f: () => void) { this.heard.delete(f) } }
    vi.stubGlobal('document', page)
    const show = (v: 'visible' | 'hidden'): void => { page.visibilityState = v; for (const f of [...page.heard]) f() }
    const s = makeShipSound()
    s.enter(flying())
    const parked = (): ReturnType<typeof flying> => { const f = flying(); f.speed = 0; f.speedAsked = 0; f.parked = true; return f }
    vi.advanceTimersByTime(250); s.update(parked())
    expect(gateNow().target).toBe(PARKED_LEVEL)
    expect(PARKED_LEVEL).toBeGreaterThan(0.1)
    expect(PARKED_LEVEL).toBeLessThan(0.7)
    setSfxOn(false)
    vi.advanceTimersByTime(250); s.update(parked())
    expect(gateNow().target).toBe(0)
    setSfxOn(true)
    vi.advanceTimersByTime(250); s.update(parked())
    expect(gateNow().target).toBe(PARKED_LEVEL)
    show('hidden')
    expect(gateNow().target).toBe(0)
    show('visible')
    expect(gateNow().target).toBe(PARKED_LEVEL)
    for (let round = 0; round < 3; round++) {
      vi.advanceTimersByTime(250); s.update(flying())
      expect(gateNow().target).toBe(1)
      vi.advanceTimersByTime(250); s.update(parked())
      expect(gateNow().target).toBe(PARKED_LEVEL)
      expect(voices()).toBe(1)
    }
    // Getting out while parked leaves nothing running.
    s.exit(); vi.advanceTimersByTime(2000)
    expect(s.nodeCount()).toBe(0)
    expect(voices()).toBe(0)
    expect(ac.listenerCount('statechange')).toBe(0)
    expect(page.heard.size).toBe(0)
    vi.unstubAllGlobals()
  })
})
