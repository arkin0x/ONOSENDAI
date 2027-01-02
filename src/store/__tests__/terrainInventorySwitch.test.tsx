/**
 * terrainInventorySwitch.test.tsx - TERRAIN's inventory in memory belongs to
 * the identity on screen (data per npub). A new field for another identity
 * (store/useTerrain.ts makeField) starts the inventory empty before the read,
 * so when IndexedDB then fails (kept 'memory') neither the TERRAIN bag nor
 * ITEMS' MINING shows the identity before's counts; the same identity's
 * new field (far away) keeps its in-memory inventory, its only copy with no
 * storage. The real sequence: syncTerrain, makeField, the read, nothing mocked
 * in the store.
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
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  relaySet: () => ['wss://relay.test'],
}))

import { createElement } from 'react'
import { useCyberspace } from '../useCyberspace'
import { fieldLoaded, setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../useTerrain'
import { mount } from '../../test/elementRoot'
import { ResourcesSection } from '../../hud/ResourcesSection'
import type { Position } from '../../lib/space'

let run = 0
let A = ''
let B = ''
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

function as(pubkey: string, at: Position = HEAD): void {
  useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
}

/** IndexedDB refusing to open from here on (a private window, a refusal), until restored. */
function refuseStorage(): () => void {
  const spy = vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('refused') })
  return () => spy.mockRestore()
}

beforeEach(() => {
  setTerrainSession(null)
  run++
  A = run.toString(16).padStart(64, 'a')
  B = run.toString(16).padStart(64, 'b')
  as(A)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('the inventory in memory across an identity switch', () => {
  it('starts empty for the next identity, so a failed read shows none of the one before\'s, in the bag or MINING', async () => {
    await syncTerrain()
    await settle()
    expect(terrainSession!.owner).toBe(A)
    expect(terrainSession!.kept).toBe('ready')
    T().carry(1, 12)
    T().gainCharges(3)
    expect(T().inventory.counts[1]).toBe(12)
    await settle()

    // Switch to B, and IndexedDB fails right after.
    const restore = refuseStorage()
    as(B)
    await syncTerrain()
    await settle()
    restore()
    expect(terrainSession!.owner).toBe(B)
    expect(terrainSession!.kept).toBe('memory')
    expect(fieldLoaded(terrainSession)).toBe(true)
    // The bag reads this inventory: nothing of A's.
    expect(T().inventory.counts).toEqual({})
    expect(T().inventory.charges).toBeUndefined()
    // MINING, mounted on the real store: the empty line, no tile.
    const m = await mount(createElement(ResourcesSection))
    expect(m.all().some((h) => h.props['data-res'] !== undefined)).toBe(false)
    expect(m.says('No blocks yet. Blocks you mine show up here.')).toBe(true)
    await m.unmount()

    // Back to A with storage: A's own, read from the device.
    as(A)
    await syncTerrain()
    await settle()
    expect(terrainSession!.owner).toBe(A)
    expect(T().inventory.counts[1]).toBe(12)
    expect(T().inventory.charges).toBe(3)
  })

  it('is kept for the same identity\'s new field (far away) when there is no storage, its only copy', async () => {
    // A's field is already made (beforeEach put A on screen); switch to B with no storage.
    await syncTerrain()
    const restore = refuseStorage()
    as(B)
    await syncTerrain()
    await settle()
    expect(terrainSession!.owner).toBe(B)
    expect(terrainSession!.kept).toBe('memory')
    T().carry(4, 5)
    const first = terrainSession
    const far = { ...HEAD, x: HEAD.x + (1n << 31n) }  // past FAR: a new field
    useCyberspace.setState({ position: far, cursor: far })
    await syncTerrain()
    await settle()
    restore()
    expect(terrainSession).not.toBe(first)
    expect(terrainSession!.owner).toBe(B)
    expect(T().inventory.counts[4]).toBe(5)
  })
})
