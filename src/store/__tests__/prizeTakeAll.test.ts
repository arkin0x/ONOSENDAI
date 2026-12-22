/**
 * prizeTakeAll.test.ts - TAKE ALL on the prize strip: it takes every prize
 * waiting (Quarry Charges and the Compiler into the inventory, shards into
 * ITEMS) exactly once; closing the picker or a card leaves the toys
 * orbiting; and no hide-only path (PUT AWAY) remains.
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

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { useQuarry } from '../useQuarry'
import { useBlueprints } from '../useBlueprints'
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
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  useCyberspace.setState({ walking: false })
  run++
  A = run.toString(16).padStart(64, 'e')
  useWalk.setState({ gravity: false })
  useQuarry.setState({ charges: [], drops: [], owner: '', version: 0, tally: { placed: 0, quarried: 0 } })
  as(A)
})

import { newShard, toPayload } from 'sno-core/shards'
import { useInventory } from '../useInventory'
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
    await PrizePanel.takeAllWithFlight(useBlueprints.getState().toys)
    expect(useBlueprints.getState().toys).toHaveLength(0)
    expect(T().inventory.charges).toBe(charges + 7)
    expect(T().inventory.compiler).toBe('made')
    expect(Object.keys(useInventory.getState().items).length).toBe(items + 1)
    expect(T().message).toMatch(/Quarry Charges: slot \d\./)
    // A second press finds nothing left, so nothing is credited twice.
    await PrizePanel.takeAllWithFlight(useBlueprints.getState().toys)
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
