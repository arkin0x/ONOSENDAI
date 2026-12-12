/**
 * flareSound.test.ts - a beacon flare's sounds (lib/flare/flareSound.ts)
 * starting and stopping, on a stand-in audio context that records every
 * source started and stopped: the fizz until it is stopped, the sizzle
 * fading out by IGNITE_FADE_S, and the hum near a lit flare, louder nearer,
 * let go once nothing is near, and silenced the moment a sound gate closes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gate = vi.hoisted(() => ({ open: true }))
const fake = vi.hoisted(() => {
  const param = () => ({ value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {}, setTargetAtTime: (v: number) => { last.target = v } })
  const last = { target: 0 }
  const started: Array<{ stopAt: number | null }> = []
  const node = () => ({ connect: () => {}, disconnect: () => { gone.n++ } })
  const gone = { n: 0 }
  const source = () => {
    const s = { ...node(), stopAt: null as number | null, start: () => { started.push(s) }, stop: (t?: number) => { s.stopAt = t ?? 0 }, frequency: param(), type: '', buffer: null as unknown, loop: false }
    return s
  }
  const ctx = {
    currentTime: 10, sampleRate: 8000, state: 'running', resume: async () => {},
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), type: '', frequency: param(), Q: param() }),
    createOscillator: source,
    createBufferSource: source,
    createBuffer: (_c: number, n: number) => { const d = new Float32Array(n); return { getChannelData: () => d } },
  }
  return { ctx, started, last, gone }
})
vi.mock('../../audioContext', () => ({ audioContext: () => fake.ctx }))
vi.mock('../../sfx', () => ({ sfxAllowed: () => gate.open }))
vi.mock('../../blueprint/smashSound', () => ({ smashOut: () => ({ connect: () => {}, disconnect: () => {} }) }))

import { FUSE_LET_GO_MS, HUM_PEAK, HUM_RANGE, IGNITE_FADE_S, flareHum, fuseFizz, humLevel, igniteSizzle } from '../flareSound'
import { hearingFrom, nearestBurning } from '../flareView'

const sounding = (): number => fake.started.filter((s) => s.stopAt === null).length

beforeEach(() => { gate.open = true; fake.started.length = 0; flareHum.stop() })
afterEach(() => { flareHum.stop(); vi.useRealTimers() })

describe('the fuse\'s fizz', () => {
  it('sounds until it is stopped, then every voice of it stops; stopping again does nothing', () => {
    const stop = fuseFizz()
    expect(fake.started.length).toBeGreaterThan(0)
    expect(sounding()).toBe(fake.started.length)
    stop()
    expect(sounding()).toBe(0)
    stop()
    expect(sounding()).toBe(0)
  })

  it('is silent while a sound gate is closed (MUTE ALL, Sound effects off, TV, a hidden page)', () => {
    gate.open = false
    const stop = fuseFizz()
    expect(fake.started).toHaveLength(0)
    stop()
  })
})

describe('the sizzle as it goes off', () => {
  it('plays at once and every voice of it is over by the end of its fade', () => {
    igniteSizzle()
    expect(fake.started.length).toBeGreaterThanOrEqual(5)
    for (const s of fake.started) {
      expect(s.stopAt).not.toBeNull()
      expect(s.stopAt!).toBeLessThanOrEqual(fake.ctx.currentTime + IGNITE_FADE_S + 0.2)
    }
    // It lasts a few seconds: its longest voices ring on into the fade.
    expect(Math.max(...fake.started.map((s) => s.stopAt!))).toBeGreaterThan(fake.ctx.currentTime + 3)
  })
})

describe('the hum near a lit flare', () => {
  it('is loudest at the flare, quieter further off, silent from HUM_RANGE', () => {
    expect(humLevel(0)).toBe(HUM_PEAK)
    expect(humLevel(HUM_RANGE / 2)).toBeLessThan(HUM_PEAK)
    expect(humLevel(HUM_RANGE / 2)).toBeGreaterThan(humLevel(HUM_RANGE * 0.9))
    expect(humLevel(HUM_RANGE)).toBe(0)
    expect(humLevel(Infinity)).toBe(0)
  })

  it('is loud by the nearest flare burning on your plane; one still on its fuse makes no hum', () => {
    const me = { x: 100n, y: 100n, z: 100n }
    const burning = { at: { x: 130n, y: 100n, z: 140n }, plane: 0 }
    expect(nearestBurning([burning], me, 0)).toBe(50)
    expect(nearestBurning([burning, { at: { x: 103n, y: 104n, z: 100n }, plane: 0 }], me, 0)).toBe(5)
    expect(nearestBurning([{ at: me, plane: 0, mining: true }], me, 0)).toBe(Infinity)
    expect(nearestBurning([{ at: me, plane: 1 }], me, 0)).toBe(Infinity)
    expect(humLevel(nearestBurning([], me, 0))).toBe(0)
  })

  it('reaches 64 gibsons, with the same falloff (owner: "audible in a 64 gibson radius")', () => {
    expect(HUM_RANGE).toBe(64)
    expect(humLevel(63)).toBeGreaterThan(0)
    expect(humLevel(64)).toBe(0)
    expect(humLevel(32)).toBeCloseTo(HUM_PEAK * 0.25)
  })

  it('is heard from your head, or while you spectate from the avatar you watch', () => {
    const head = { x: 1n, y: 2n, z: 3n }
    const watched = { x: 9000n, y: 2n, z: 3n }
    expect(hearingFrom({ spectate: null, anchor: watched, anchorPlane: 1, plane: 0 }, head)).toEqual({ at: head, plane: 0 })
    expect(hearingFrom({ spectate: { pubkey: 'b' }, anchor: watched, anchorPlane: 1, plane: 0 }, head)).toEqual({ at: watched, plane: 1 })
  })

  it('starts when near, follows the level, and is let go once nothing is near', () => {
    vi.useFakeTimers()
    flareHum.set(0)
    expect(flareHum.on()).toBe(false)
    flareHum.set(humLevel(4))
    expect(flareHum.on()).toBe(true)
    expect(fake.last.target).toBeCloseTo(humLevel(4))
    const n = sounding()
    expect(n).toBeGreaterThan(0)
    // Walked away (or the flare ended): it fades, and its voices are let go a moment later.
    flareHum.set(0)
    expect(flareHum.on()).toBe(true)
    vi.advanceTimersByTime(2000)
    expect(flareHum.on()).toBe(false)
    expect(sounding()).toBe(0)
  })

  it('back near before it is let go keeps the same voices; a gate closing silences it at once', () => {
    vi.useFakeTimers()
    flareHum.set(humLevel(10))
    const n = fake.started.length
    flareHum.set(0)
    vi.advanceTimersByTime(500)
    flareHum.set(humLevel(10))
    vi.advanceTimersByTime(3000)
    expect(flareHum.on()).toBe(true)
    expect(fake.started.length).toBe(n)
    gate.open = false
    flareHum.set(humLevel(10))
    expect(flareHum.on()).toBe(false)
    expect(sounding()).toBe(0)
  })
})

describe('the fuse let go (review of #1250)', () => {
  it('disconnects its bus once its voices have stopped', async () => {
    vi.useFakeTimers()
    const stop = fuseFizz()
    const before = fake.gone.n
    stop()
    expect(fake.gone.n).toBe(before)
    await vi.advanceTimersByTimeAsync(FUSE_LET_GO_MS)
    expect(fake.gone.n).toBe(before + 1)
  })
})
