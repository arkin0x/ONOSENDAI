/**
 * footstepsMossStand.test.ts - where you stand on Mossweave outlives a sound
 * that fails (store/footsteps.ts footstepFrame): once the frame knows the
 * block under you is Mossweave, a footfall that cannot be played must not
 * take the ground's glow and slower walk away for that frame.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
const h = vi.hoisted(() => ({ moss: true }))
vi.mock('../useTerrain', async (orig) => {
  const mod = await orig<typeof import('../useTerrain')>()
  return {
    ...mod,
    // A field whose every block is Mossweave (71) or rock (1), as the test says.
    get terrainSession() { return { world: { blockCs: () => (h.moss ? 71 : 1) } } },
    headNow: () => ({ x: 0n, y: 0n, z: 0n }),
    offsetOf: () => [0, 0, 0],
  }
})

import { footstepFrame, resetFootsteps } from '../footsteps'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { sfx } from '../../lib/sfx'
import { MOSSWEAVE } from '../../lib/materials/materialRecipes'
import { mossStand, mossUnderfoot } from '../../lib/materials/mossSteps'
import type { Position } from '../../lib/space'

const HEAD: Position = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }

beforeEach(() => {
  h.moss = true
  resetFootsteps()
  mossStand(null)
  useCyberspace.setState({ cursor: { ...HEAD }, scaleExp: 0, walking: true, spectate: null, exploreIndex: null, focus: null, transit: null })
  useWalk.setState({ gravity: true, falling: false, riding: false })
})

afterEach(() => {
  vi.restoreAllMocks()
  mossStand(null)
})

/** One frame after a step along +X, the footfall's sound as the test left it. */
function step(now: number): void {
  footstepFrame(now - 120)
  useCyberspace.setState({ cursor: { ...HEAD, x: HEAD.x + 1n } })
  footstepFrame(now)
}

describe('standing on Mossweave when the footfall cannot sound', () => {
  it('the fixture is Mossweave underfoot: a frame says so, and rock says not', () => {
    expect(MOSSWEAVE).toBe(71)
    vi.spyOn(sfx, 'play').mockReturnValue(true)
    step(2000)
    expect(mossUnderfoot()).toBe(true)
    h.moss = false
    step(3000)
    expect(mossUnderfoot()).toBe(false)
  })

  it('a footfall that throws leaves you standing on the Mossweave the frame found', () => {
    const play = vi.spyOn(sfx, 'play').mockImplementation((name) => { if (name === 'step') throw new Error('no sound'); return true })
    expect(() => step(2000)).not.toThrow()
    // The footfall was asked for (so the frame got that far) and failed.
    expect(play.mock.calls.some((c) => c[0] === 'step')).toBe(true)
    expect(mossUnderfoot()).toBe(true)
  })
})
