/**
 * swarmSoundVoices.test.ts - the swarm pod's sounds keep to their voices:
 * at most FLIGHT_VOICES hisses and IMPACT_VOICES impacts at once, the oldest
 * giving way to a new one; and with the Sound effects gates shut nothing is
 * made at all.
 */

import { describe, expect, it, vi } from 'vitest'

const ctxMade = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../audioContext', () => ({ audioContext: () => { ctxMade.n++; return null } }))
vi.mock('../../sfx', () => ({ sfxAllowed: () => false }))

import { FLIGHT_VOICES, IMPACT_VOICES, VoicePool, flight, impact, launch, spinStart, coverOpen, coverClose, armClick, flightPool } from '../swarmSound'

describe('the swarm pod\'s voices', () => {
  it('caps at its size; a new one past it takes the oldest', () => {
    const p = new VoicePool(FLIGHT_VOICES)
    const taken = Array.from({ length: FLIGHT_VOICES }, () => p.take())
    expect(taken.every((t) => !t.stolen)).toBe(true)
    expect(new Set(taken.map((t) => t.voice)).size).toBe(FLIGHT_VOICES)
    expect(p.active).toBe(FLIGHT_VOICES)
    const next = p.take()
    expect(next.stolen).toBe(true)
    expect(next.voice).toBe(taken[0].voice)
    expect(p.active).toBe(FLIGHT_VOICES)
    p.free(taken[3].voice)
    expect(p.take()).toEqual({ voice: taken[3].voice, stolen: false })
  })

  it('the caps are small: 6 hisses, 4 impacts', () => {
    expect(FLIGHT_VOICES).toBe(6)
    expect(IMPACT_VOICES).toBe(4)
  })

  it('with Sound effects off (or MUTE ALL), nothing sounds and no voice is held', () => {
    for (let i = 0; i < 20; i++) { launch(1); flight(-1, 0, 1); impact(false, 0) }
    spinStart(3000); coverOpen(); coverClose(); armClick()
    expect(ctxMade.n).toBe(0)
    expect(flightPool.active).toBe(0)
  })
})
