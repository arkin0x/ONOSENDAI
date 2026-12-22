/**
 * swingAtNothing.test.ts - SMASH with nothing in reach under the cross
 * (owner, 2026-12-03, decision 3 (b): SMASH is always there and always
 * active; "swinging at nothing plays a brief downswing only, no ceremony"):
 * one swing, no hold, no words, nothing spent, and a press during the swing
 * does not start it again. The relay is mocked.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useTerrain } from '../../../store/useTerrain'
import { holdSmash, swingAtNothing } from '../smashRun'
import { cancelSmashHold, useSmashHold } from '../../../terrain/smashHold'
import { terrainCursor } from '../../../scene/TerrainLayer'
import { SWING_MS } from '../smash'

afterEach(() => {
  cancelSmashHold()
  useSmashHold.setState({ swingAt: null })
  terrainCursor.hit = null
})

describe('SMASH at nothing', () => {
  it('with no block under the cross swings once and says nothing: no hold starts', () => {
    terrainCursor.hit = null
    const said = useTerrain.getState().message
    holdSmash()
    expect(useSmashHold.getState().since).toBeNull()
    expect(useSmashHold.getState().swingAt).not.toBeNull()
    // No "Aim at a block." or reach line: the same message as before the press.
    expect(useTerrain.getState().message).toBe(said)
  })

  it('a press during the swing does not start it again; one after it does', () => {
    const t = 50_000
    expect(swingAtNothing(t)).toBe(true)
    expect(useSmashHold.getState().swingAt).toBe(t)
    expect(swingAtNothing(t + SWING_MS - 1)).toBe(false)
    expect(useSmashHold.getState().swingAt).toBe(t)
    expect(swingAtNothing(t + SWING_MS)).toBe(true)
    expect(useSmashHold.getState().swingAt).toBe(t + SWING_MS)
  })

  it('never swings over a hold under way', () => {
    useSmashHold.setState({ since: 1, ms: 3000 })
    expect(swingAtNothing(10_000)).toBe(false)
    expect(useSmashHold.getState().swingAt).toBeNull()
    useSmashHold.setState({ since: null })
  })
})
