/**
 * blockSounds.test.ts: the mine and place sounds at TERRAIN's real code
 * paths (store/useTerrain.ts mine and place; owner item #35, 2026-12-09).
 * Your own block mined asks lib/sfx.ts for one `mine`, your own block placed
 * for one `place`, on a face or in open air; a refused mine or place asks for
 * nothing, and so does the tour. Opening TERRAIN fetches the files. Whether
 * A rare block mined into your bag (owner, 2026-12-11) asks for its tier's
 * sound in place of `mine`, never both. Whether
 * the sound is let out (MUTE ALL, Sound effects, TV) is sfx's own gate,
 * tested in lib/__tests__/sfxFiles.test.ts. IndexedDB is fake-indexeddb; the
 * relay is mocked.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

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
const files = vi.hoisted(() => ({ preloads: 0, banks: [] as string[] }))
vi.mock('../../lib/sfxFiles', async (orig) => {
  const mod = await orig<typeof import('../../lib/sfxFiles')>()
  return { ...mod, preloadSfxFiles: (_now?: number, bank = 'blocks') => { files.preloads++; files.banks.push(bank) } }
})

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { CORE_BLOCK } from '../../lib/gravityWell/wellRules'
import { sfx } from '../../lib/sfx'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY } from '../../lib/terrain/blocks'
import { RARE_TIERS } from '../../lib/sfxFiles'
import type { RayHit } from '../../lib/terrain/raycast'

let identityNo = 0
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const hitAt = (dx: number, dy: number, dz: number): RayHit => ({ cell: [dx, dy, dz], normal: [0, 1, 0], distance: 1 })

function solidCells(n: number): Array<[number, number, number]> {
  const s = terrainSession!
  const out: Array<[number, number, number]> = []
  for (let y = 1; y < 32 && out.length < n; y++) for (let z = 0; z < 32 && out.length < n; z++) for (let x = 0; x < 32 && out.length < n; x++) {
    if (x === 16 && z === 16) continue
    if (s.world.blockCs(x, y, z) !== EMPTY && s.world.blockCs(x, y - 1, z) !== EMPTY) out.push([x, y, z])
  }
  return out
}

async function openSurveyed(): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
}

let play: MockInstance<typeof sfx.play>
const asked = (name: string): number => play.mock.calls.filter((c) => c[0] === name).length

beforeEach(async () => {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  identityNo++
  const A = identityNo.toString(16).padStart(64, 'e')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
  files.preloads = 0
  files.banks = []
  play = vi.spyOn(sfx, 'play').mockReturnValue(true)
})

afterEach(() => { play.mockRestore() })

describe('the block sounds', () => {
  it('opening TERRAIN fetches the files, the wells\' and the rare tiers\' with them', async () => {
    await T().enter()
    expect(files.banks).toEqual(['blocks', 'wells', 'rare'])
  })

  it('opening TERRAIN under MUTE ALL, Sound effects off or TV fetches nothing', async () => {
    const { useSoundMutes } = await import('../useSoundMutes')
    const { setTvOn } = await import('../tvOn')
    useSoundMutes.setState({ master: true })
    try { await T().enter() } finally { useSoundMutes.setState({ master: false }) }
    await T().exit()
    setTvOn(true)
    try { await T().enter() } finally { setTvOn(false) }
    expect(files.preloads).toBe(0)
  })

  it('a block mined: one mine; one placed: one place', async () => {
    await openSurveyed()
    const [c1, c2] = solidCells(2)
    expect(T().mine(hitAt(...c1))).toBe(true)
    expect(asked('mine')).toBe(1)
    expect(T().mine(hitAt(...c2))).toBe(true)
    expect(asked('mine')).toBe(2)
    expect(asked('place')).toBe(0)
    T().selectSlot(T().inventory.hotbar.findIndex((h) => h > 0))
    expect(T().place({ cell: [c1[0], c1[1] - 1, c1[2]], normal: [0, 1, 0], distance: 1 })).toBe(true)
    expect(asked('place')).toBe(1)
    expect(asked('mine')).toBe(2)
  })

  it('a refused mine or place, or one at an empty cell, is silent', async () => {
    await openSurveyed()
    // Out of reach.
    expect(T().mine(hitAt(-40, 5, 5))).toBe(false)
    // Nothing there.
    const s = terrainSession!
    let empty: [number, number, number] | null = null
    for (let y = 30; y > 1 && !empty; y--) if (s.world.blockCs(20, y, 20) === EMPTY) empty = [20, y, 20]
    expect(T().mine(hitAt(...empty!))).toBe(false)
    // Nothing to place: nothing mined yet.
    expect(T().place(hitAt(...empty!))).toBe(false)
    expect(T().place(hitAt(-40, 5, 5))).toBe(false)
    expect(play).not.toHaveBeenCalled()
  })

  it('no terrain session: nothing', () => {
    expect(T().mine(hitAt(1, 1, 1))).toBe(false)
    expect(T().place(hitAt(1, 1, 1))).toBe(false)
    expect(play).not.toHaveBeenCalled()
  })
})

describe('the rare blocks (owner, 2026-12-11: "special sounds for mining rare blocks")', () => {
  /**
   * A rare block of your own at `c`, by TERRAIN's own way: the ground there mined, the kind carried, chosen and placed
   * back. Singularity cores are the one kind PLACE no longer sets as a block: they pool into a gravity well
   * (DECK-0010 §8.12.3, store/useGravityWells.ts), so a core is set in the ground directly, as a block of yours.
   */
  function rareAt(c: [number, number, number], id: number): void {
    expect(T().mine(hitAt(...c))).toBe(true)
    if (id === CORE_BLOCK) {
      // Set in the ground and in your own layer, as a core placed by you before wells would stand there.
      const world = terrainSession!.world
      expect(world.setCs(c[0], c[1], c[2], id)).not.toBeNull()
      const at = world.locate(c[0], c[1], c[2])
      ;(at.slot as unknown as { own: Uint8Array }).own[at.cell] = id
    } else {
      T().carry(id, 1)
      T().assignSlot(id, 2)
      T().selectSlot(2)
      expect(T().place({ cell: [c[0], c[1] - 1, c[2]], normal: [0, 1, 0], distance: 1 })).toBe(true)
    }
    expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(id)
  }

  it('each tier mined: its own sound, once, and no mine clink with it; the block is carried', async () => {
    await openSurveyed()
    const cells = solidCells(RARE_TIERS.length)
    RARE_TIERS.forEach((t, i) => {
      rareAt(cells[i], t.id)
      const had = T().inventory.counts[t.id] ?? 0
      play.mockClear()
      expect(T().mine(hitAt(...cells[i]))).toBe(true)
      expect(play.mock.calls.map((c) => c[0])).toEqual([t.sound])
      expect(T().inventory.counts[t.id] ?? 0).toBe(had + 1)
    })
  })

  it('a common block mined: the mine clink, as before, and no tier', async () => {
    await openSurveyed()
    const [c] = solidCells(1)
    play.mockClear()
    expect(T().mine(hitAt(...c))).toBe(true)
    expect(play.mock.calls.map((x) => x[0])).toEqual(['mine'])
  })
})
