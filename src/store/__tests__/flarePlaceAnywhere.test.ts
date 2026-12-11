/**
 * flarePlaceAnywhere.test.ts - a beacon flare is placed anywhere in reach
 * (owner, 2026-12-11: "why can I only place flares in surveyed or developed
 * chunks? I should be able to place them anywhere"), through the real
 * TERRAIN store: in a chunk nobody surveyed it is lit, and its air ghost is
 * not refused, while a block there still asks for a survey first. Against a
 * mock relay, LOCAL, with a throwaway key: nothing is published.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  publish: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  subscribe: vi.fn(() => () => {}),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { airRefusal, setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { resetFlaresForTest, setFlareMiner, useFlares } from '../useFlares'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { flareSlotOf } from '../../lib/flare/flareItem'

let run = 0
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()

beforeEach(async () => {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  resetFlaresForTest()
  run++
  const me = run.toString(16).padStart(64, 'e')
  useCyberspace.setState({ identity: { pubkey: me, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
  useWalk.setState({ gravity: false })
  // The work never finishes here: the flare stays lit with its fuse, which is all this asks.
  setFlareMiner(() => ({ done: new Promise(() => {}), cancel: () => {} }))
})

afterEach(() => {
  setFlareMiner(null)
  resetFlaresForTest()
})

/** A cell of open air in the chunk you stand in, a few gibsons from you. */
const OPEN: [number, number, number] = [16, 16, 21]

describe('a beacon flare is placed anywhere in reach', () => {
  it('in a chunk nobody surveyed: lit there, its ghost not refused; a block there still waits for a survey', async () => {
    await T().enter()
    const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
    expect(terrainSession!.surveyedKeys.has(key)).toBe(false)
    expect(terrainSession!.world.slotByKey(key)?.surveyed ?? false).toBe(false)

    // A block in hand first: the survey gate stands for blocks.
    useTerrain.setState({ inventory: { ...T().inventory, counts: { 5: 3 }, hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 } })
    expect(T().place(null, { cell: OPEN, eye: null })).toBe(false)
    expect(T().message).toBe('Survey this chunk first.')
    expect(airRefusal(terrainSession!, { cell: OPEN, eye: null })).toBe('Survey this chunk first.')

    // A flare in hand: lit where the ghost stands.
    T().gainFlare(42)
    const inv = T().inventory
    useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(flareSlotOf(42)) } })
    expect(airRefusal(terrainSession!, { cell: OPEN, eye: null })).toBeNull()
    expect(T().place(null, { cell: OPEN, eye: null })).toBe(true)
    const own = useFlares.getState().own
    expect(own?.block).toBe(42)
    const o = terrainSession!.world.origin
    expect(own?.at).toEqual({ x: o.x + BigInt(OPEN[0]), y: o.y + BigInt(OPEN[1]), z: o.z + BigInt(OPEN[2]) })
    // Nothing was written into the chunk, and it is still unsurveyed.
    expect(terrainSession!.surveyedKeys.has(key)).toBe(false)
    expect([...terrainSession!.pending.values()].reduce((n, l) => n + l.length, 0)).toBe(0)
  })
})
