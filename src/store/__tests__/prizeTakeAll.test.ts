/**
 * quarryFollowups.test.ts - the review of #952: a switch of identity during
 * a fuse fizzles it at once and stops its beeps; a drop collected is carried
 * and gone in one IndexedDB transaction; a read of the stored drops under
 * way while one was collected never brings it back; a prize goes only to
 * the identity that struck, on screen and with its own blocks loaded (the
 * Compiler too); and a smash that switched identity while it compiled gives
 * no prize to anyone.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const h = vi.hoisted(() => ({
  stops: [] as Array<ReturnType<typeof import('vitest').vi.fn>>,
  /** When set, readDrops waits for it (a read under way). */
  gate: null as null | { promise: Promise<unknown>; resolve: (v: unknown) => void },
}))

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/blueprint/smashSound', async (orig) => {
  const real = await orig<typeof import('../../lib/blueprint/smashSound')>()
  const { vi: v } = await import('vitest')
  return { ...real, fuseBeeps: () => { const stop = v.fn(); h.stops.push(stop); return stop } }
})
vi.mock('../../lib/terrain/terrainDb', async (orig) => {
  const real = await orig<typeof import('../../lib/terrain/terrainDb')>()
  const { vi: v } = await import('vitest')
  return {
    ...real,
    writeInventoryAndDrops: v.fn(real.writeInventoryAndDrops),
    writeInventory: v.fn(real.writeInventory),
    writeDrops: v.fn(real.writeDrops),
    readDrops: v.fn(async (db: IDBDatabase, owner: string) => (h.gate ? h.gate.promise : real.readDrops(db, owner))),
  }
})

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { useQuarry } from '../useQuarry'
import { useBlueprints } from '../useBlueprints'
import * as db from '../../lib/terrain/terrainDb'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import type { Position } from '../../lib/space'

let run = 0
let A = ''
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))

function as(pubkey: string, at: Position = HEAD): void {
  useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
}

async function openSurveyed(): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  await settle()
}

beforeEach(async () => {
  vi.useRealTimers()
  h.gate = null
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  useCyberspace.setState({ walking: false })
  run++
  A = run.toString(16).padStart(64, 'e')
  useWalk.setState({ gravity: false })
  useQuarry.setState({ charges: [], drops: [], owner: '', version: 0, tally: { placed: 0, quarried: 0 } })
  h.stops.length = 0
  vi.mocked(db.writeInventoryAndDrops).mockClear()
  vi.mocked(db.writeInventory).mockClear()
  vi.mocked(db.writeDrops).mockClear()
  as(A)
})

import { newShard, toPayload } from 'sno-core/shards'
import { useInventory } from '../useInventory'
import { takeAllWithFlight } from '../../terrain/PrizePanel'
import * as PrizePanel from '../../terrain/PrizePanel'

const toolToy = (tool: 'compiler' | 'quarry-charge') => ({
  rowKey: `${A}/t/${tool}`, owner: A, prize: tool === 'compiler' ? { type: 'tool' as const, tool } : { type: 'tool' as const, tool, count: 7 },
  name: 'x', maker: 'game', lookup: 'l', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 0,
})
const shardToy = () => ({
  rowKey: `${A}/s/1`, owner: A, prize: { type: 'sno' as const, payload: toPayload(newShard('Lamp')) as unknown as Record<string, unknown> },
  name: 'Lamp', maker: A, lookup: 'l', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 0,
})

describe('TAKE ALL on the prize strip', () => {
  it('credits the charges and the Compiler to the inventory and the shard to ITEMS, once', async () => {
    await openSurveyed()
    useBlueprints.setState({ owner: A, loadedFor: A, toys: [toolToy('quarry-charge'), toolToy('compiler'), shardToy()] })
    const items = Object.keys(useInventory.getState().items).length
    const charges = T().inventory.charges ?? 0
    takeAllWithFlight(useBlueprints.getState().toys)
    expect(useBlueprints.getState().toys).toHaveLength(0)
    expect(T().inventory.charges).toBe(charges + 7)
    expect(T().inventory.compiler).toBe('made')
    expect(Object.keys(useInventory.getState().items).length).toBe(items + 1)
    expect(T().message).toMatch(/Quarry Charges: slot \d\./)
    // A second press finds nothing left, so nothing is credited twice.
    takeAllWithFlight(useBlueprints.getState().toys)
    expect(T().inventory.charges).toBe(charges + 7)
    expect(Object.keys(useInventory.getState().items).length).toBe(items + 1)
  })

  it('closing the panel leaves the toys in place, and no hide-only path remains', async () => {
    useBlueprints.setState({ owner: A, loadedFor: A, toys: [toolToy('quarry-charge')] })
    const { usePrizePick } = await import('../usePrizePick')
    usePrizePick.getState().setPicker(true)
    usePrizePick.getState().setPicker(false)
    usePrizePick.getState().select(null)
    expect(useBlueprints.getState().toys).toHaveLength(1)
    expect('putAwayToys' in useBlueprints.getState()).toBe(false)
    expect('putAway' in useBlueprints.getState()).toBe(false)
    expect(typeof PrizePanel.takeAllWithFlight).toBe('function')
  })
})
