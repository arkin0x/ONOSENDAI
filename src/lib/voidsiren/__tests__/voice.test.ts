import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gate = { allowed: true }
const ac = { state: 'running', currentTime: 10, destination: {} }
vi.mock('../../audioContext', () => ({ audioContext: () => ac, wantSound: () => {} }))
vi.mock('../../audioWake', () => ({ whenRunning: (c: unknown, play: (c: unknown, t: number) => void) => play(c, (c as typeof ac).currentTime) }))
vi.mock('../../sfx', () => ({ sfxAllowed: () => gate.allowed }))

import { hush, pluckTine, setTineVoice, voiceOpen, wakeVoice } from '../voice'

const plucked: number[] = []
let closed = 0
const fake = { tail: 2, open: () => ({ pluck: (i: number) => { plucked.push(i) }, close: () => { closed++ } }) }

describe('when the Voidsiren may be heard', () => {
  beforeEach(() => { vi.useFakeTimers(); gate.allowed = true; ac.currentTime = 10; plucked.length = 0; closed = 0; setTineVoice(fake) })
  afterEach(() => { hush(); vi.useRealTimers() })

  it('a pluck sounds on the voice it is given', () => {
    pluckTine(4)
    expect(plucked).toEqual([4])
    expect(voiceOpen()).toBe(true)
  })
  it('muted, or hidden: no sound and no voice', () => {
    gate.allowed = false
    wakeVoice()
    pluckTine(4)
    expect(plucked).toEqual([])
    expect(voiceOpen()).toBe(false)
  })
  it('muted while it rings: closed within a moment', () => {
    pluckTine(4)
    gate.allowed = false
    vi.advanceTimersByTime(200)
    expect(closed).toBe(1)
    expect(voiceOpen()).toBe(false)
  })
  it('put away: closed at once, and only once', () => {
    pluckTine(4)
    hush()
    hush()
    expect(closed).toBe(1)
  })
  it('rung out: let go of', () => {
    pluckTine(4)
    ac.currentTime = 11
    vi.advanceTimersByTime(300)
    expect(voiceOpen()).toBe(true)
    ac.currentTime = 12.5
    vi.advanceTimersByTime(300)
    expect(voiceOpen()).toBe(false)
  })
})
