/**
 * swarmHitMarker.test.ts - a hit's boom fades with distance, its marker never does (owner, 2026-12-17: "a
 * constant-volume hit noise that also plays that indicates a hit, kinda like in call-of-duty"); the marker keeps to
 * its voices and its gap through a barrage, and a hit whose boom merges into an earlier one still ticks.
 */

import { describe, expect, it, vi } from 'vitest'

interface FakeNode { kind: string; level?: number; to: FakeNode[]; [k: string]: unknown }

/** Enough of an AudioContext for the swarm's sounds, keeping every gain node's first level and every connection. */
function fakeContext(): { currentTime: number; gains: FakeNode[]; filters: FakeNode[] } {
  const gains: FakeNode[] = []
  const filters: FakeNode[] = []
  const param = (owner?: FakeNode): unknown => ({
    setValueAtTime: (v: number) => { if (owner && owner.level === undefined) owner.level = v },
    exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {}, cancelScheduledValues: () => {}, setTargetAtTime: () => {},
  })
  const node = (kind: string): FakeNode => { const n: FakeNode = { kind, to: [] }; n.connect = (o: FakeNode) => { n.to.push(o) }; n.disconnect = () => {}; return n }
  const source = (kind: string): FakeNode => {
    const s = node(kind)
    Object.assign(s, { playbackRate: param(), frequency: param(), detune: param(), start: () => {}, onended: null })
    s.stop = () => { const f = s.onended as (() => void) | null; s.onended = null; f?.() }
    return s
  }
  return {
    state: 'running', currentTime: 0, sampleRate: 48000, destination: node('out'), gains, filters,
    createGain: () => { const g = node('gain'); g.gain = param(g); gains.push(g); return g },
    createStereoPanner: () => { const p = node('pan'); p.pan = param(); return p },
    createBiquadFilter: () => { const f = node('filter'); Object.assign(f, { type: 'lowpass', Q: param(), frequency: param(f), gain: param() }); filters.push(f); return f },
    createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => source('buffer'),
    createOscillator: () => ({ ...source('osc'), type: 'sine' }),
    resume: () => Promise.resolve(),
  } as unknown as { currentTime: number; gains: FakeNode[]; filters: FakeNode[] }
}

const ac = vi.hoisted(() => ({ ctx: null as unknown }))
vi.mock('../../audioContext', () => ({ audioContext: () => ac.ctx }))
vi.mock('../../sfx', () => ({ sfxAllowed: () => true }))
vi.mock('../../blueprint/smashSound', () => ({ preloadSmashSounds: () => {}, smashBuffersNow: () => ({}), smashOut: () => ({ connect: () => {} }) }))

import { IMPACT_GAP_S, IMPACT_LEVEL, MARKER_GAP_S, MARKER_VOICES, impact, impactPool, markerPool } from '../swarmSound'
import { HIT_TUNING, hitLevel } from '../hitFalloff'

/** The marker's bus: a gain into a panner (the impact's goes into its lowpass first). */
const markerBuses = (c: ReturnType<typeof fakeContext>): FakeNode[] => c.gains.filter((g) => g.to.some((t) => t.kind === 'pan'))
/** The impact's bus: a gain into its lowpass. */
const impactBuses = (c: ReturnType<typeof fakeContext>): FakeNode[] => c.gains.filter((g) => g.to.some((t) => t.kind === 'filter'))

describe('the hit marker', () => {
  it('ticks at one level near or far, ahead or behind, while the boom fades with distance', () => {
    const c = fakeContext()
    ac.ctx = c
    const marks: number[] = [], booms: number[] = []
    for (const [dist, front] of [[2, 1], [12, 1], [40, 0.2], [80, -1], [300, -0.5]]) {
      c.currentTime += 1
      const m = markerBuses(c).length, b = impactBuses(c).length
      impact(false, 0, dist, front)
      expect(markerBuses(c).length).toBe(m + 1)
      expect(impactBuses(c).length).toBe(b + 1)
      marks.push(markerBuses(c)[m].level as number)
      booms.push(impactBuses(c)[b].level as number)
    }
    expect(new Set(marks)).toEqual(new Set([HIT_TUNING.markerLevel]))
    expect(booms[0]).toBeCloseTo(IMPACT_LEVEL.strike, 9)
    expect(booms[1]).toBeCloseTo(IMPACT_LEVEL.strike * hitLevel(12), 9)
    for (let i = 1; i < booms.length; i++) expect(booms[i]).toBeLessThan(booms[i - 1])
    expect(Math.min(...booms)).toBeGreaterThan(0)
  })

  it('a burst in the air hit nothing: a boom, no tick', () => {
    const c = fakeContext()
    ac.ctx = c
    c.currentTime = 5000
    impact(true, 0, 20, 1)
    expect(impactBuses(c).length).toBe(1)
    expect(markerBuses(c).length).toBe(0)
  })

  it('a hit whose boom merges into an earlier one (within IMPACT_GAP_S) still ticks', () => {
    const c = fakeContext()
    ac.ctx = c
    c.currentTime = 6000
    impact(true, 0, 20, 1)
    c.currentTime += IMPACT_GAP_S / 2
    impact(false, 0, 20, 1)
    expect(impactBuses(c).length).toBe(1)
    expect(markerBuses(c).length).toBe(1)
  })

  it('a barrage, 7 and 20 hits a second: never more than MARKER_VOICES at once, never two ticks within MARKER_GAP_S', () => {
    for (const perSecond of [7, 20]) {
      const c = fakeContext()
      ac.ctx = c
      c.currentTime = 7000 + perSecond * 100
      const start = c.currentTime
      const seconds = 3
      for (let i = 0; i < perSecond * seconds; i++) {
        c.currentTime = start + i / perSecond
        impact(false, (i % 5) / 2 - 1, 5 + (i % 9) * 8, 1)
        expect(markerPool.active).toBeLessThanOrEqual(MARKER_VOICES)
        expect(impactPool.active).toBeLessThanOrEqual(4)
      }
      const ticks = markerBuses(c).length
      expect(ticks).toBeLessThanOrEqual(Math.floor(seconds / MARKER_GAP_S) + 1)
      // At 7 a second every hit is far enough apart to tick.
      if (perSecond === 7) expect(ticks).toBe(perSecond * seconds)
      else expect(ticks).toBeGreaterThan(seconds * 5)
    }
  })
})
