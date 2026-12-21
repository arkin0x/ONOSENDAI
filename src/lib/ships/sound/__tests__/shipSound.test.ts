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

import { makeShipSound, shipSoundAllowed, voiceInputOf } from '../shipSound'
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
