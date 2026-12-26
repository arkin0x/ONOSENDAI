/**
 * unknownBlockKept.test.ts: a block this client has no kind for (a later
 * revision's id: DECK-0009 §2.3) is kept when it is taken out, not lost
 * (store/useTerrain.ts mine and blast, lib/terrain/blocks.ts kindId): it is
 * carried under its own id, synced under it, and placed back as it was. The
 * extension marker (255) is still carried as nothing.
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

// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
vi.mock('../../lib/hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../lib/hammer/hammerRules')>()), takeRule: () => 'take' }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { DECK_TO_KIND, EMPTY, KINDS, blockName, kindId } from '../../lib/terrain/blocks'
import type { RayHit } from '../../lib/terrain/raycast'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const hitAt = (c: [number, number, number]): RayHit => ({ cell: c, normal: [0, 1, 0], distance: 1 })
/** An id no kind here covers: one a later revision could give a made block. */
const LATER = 191
let who = 0

/** `n` cells of ground in reach, each on another, holding `id` as your own change. */
function yours(n: number, id: number): Array<[number, number, number]> {
  const s = terrainSession!, out: Array<[number, number, number]> = []
  for (let y = 1; y < 32 && out.length < n; y++) for (let z = 0; z < 32 && out.length < n; z++) for (let x = 0; x < 32 && out.length < n; x++) {
    if ((x === 16 && z === 16) || s.world.blockCs(x, y, z) === EMPTY || s.world.blockCs(x, y - 1, z) === EMPTY) continue
    if (!s.world.setCs(x, y, z, id)) continue
    // Yours: in your own blocks too, as a layer read back leaves it. The drawn cell alone would yield the ground under it.
    const at = s.world.locate(x, y, z)
    at.slot!.own![at.cell] = id
    out.push([x, y, z])
  }
  expect(out).toHaveLength(n)
  return out
}

beforeEach(async () => {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useWalk.setState({ gravity: false })
  const pubkey = (++who).toString(16).padStart(64, 'e')
  useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
})

describe('a block from a later version', () => {
  it('has no kind here, and says so', () => {
    expect(DECK_TO_KIND[LATER]).toBeUndefined()
    expect(blockName(LATER)).toBe('Unknown block')
  })

  it('mined, is carried under its own id, and placed back is the same block', () => {
    const [c] = yours(1, LATER)
    expect(T().mine(hitAt(c))).toBe(true)
    expect(T().inventory.counts[LATER]).toBe(1)
    expect(T().inventory.counts[255]).toBeUndefined()
    T().selectSlot(T().inventory.hotbar.indexOf(LATER))
    expect(T().place(hitAt([c[0], c[1] - 1, c[2]]))).toBe(true)
    expect(terrainSession!.world.blockCs(...c)).toBe(LATER)
    expect(T().inventory.counts[LATER]).toBeUndefined()
  })

  it('blasted, its drop carries it', () => {
    const [c] = yours(1, LATER)
    expect(T().blast([c])).toEqual([{ at: c, id: LATER, carry: LATER, natural: false }])
  })

  it('the extension marker is still carried as nothing', () => {
    const [a, b] = yours(2, 255)
    expect(T().mine(hitAt(a))).toBe(true)
    expect(T().blast([b])[0].carry).toBe(0)
    expect(T().inventory.counts[255]).toBeUndefined()
  })

  it('every known kind is carried as itself, and only block ids are', () => {
    for (const k of KINDS) expect(kindId(k.id)).toBe(k.id)
    expect(kindId(EMPTY)).toBe(EMPTY)
    for (const bad of [255, 256, 300, -1, 1.5, NaN]) expect(kindId(bad)).toBe(255)
  })
})
