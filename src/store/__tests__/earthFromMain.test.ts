/**
 * earthFromMain.test.ts - the compass's EARTH pressed in MAIN (TERRAIN, walking), from the owner's phone test of #1230
 * (2026-12-11):
 *
 * - "3D compass > Earth brings me to Earth but leaves the zoom at 2^0; it must bring me to 2^52." EARTH's view ends the
 *   walk, and TERRAIN closing with it put its own zoom back over EARTH's (store/useTerrain.ts). A view that takes the
 *   scene at a zoom of its own keeps it; leaving the view goes back to TERRAIN's. A view that names no zoom (VIEW AT, a
 *   target, a /C/ link) still gets the zoom from before TERRAIN back.
 * - "I had not taken any actions, and my chain chip showed nothing. pressing Earth and then returning made my spawn
 *   point marker disappear." From MAIN, EARTH lined up dataspace itself (hud/HyperspacePanel.tsx viewEarth), so an
 *   identity that spawned in ideaspace came back to dataspace, where its spawn's mark is not drawn (scene/SpawnMarker.tsx
 *   draws it only in its own plane: SpawnMarker.tsx spawnMarkDrawn). Now the planet's plane is the view's alone, as it
 *   always was in VIEW.
 */

import 'fake-indexeddb/auto'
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

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useTerrain } from '../useTerrain'
import { viewEarth } from '../../hud/HyperspacePanel'
import { EARTH_SCALE_EXP } from '../../lib/hyperspace/interest'
import { currentPadMode, recall } from '../padMode'
import { openFreeView, pressView } from '../viewToggle'
import { following } from '../followView'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { spawnMarkDrawn, spawnPlane } from '../../scene/SpawnMarker'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const cs = () => useCyberspace.getState()
const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** MAIN: TERRAIN, walking at your head, from the zoom `before` (TERRAIN's own is 2^0). */
async function main(before = 0): Promise<void> {
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  if (cs().focus) cs().clearFocus()
  useCyberspace.setState({ scaleExp: before })
  await useTerrain.getState().enter()
  await settle()
}

/**
 * RECALL from a look that took the cursor away (EARTH, a place): the cursor home first, still in VIEW (owner,
 * 2026-12-27: "when my cursor is not on my avatar, pressing recall should return my cursor to my avatar"); RECALL
 * again, behind you (owner, 2026-12-21).
 */
function recallHomeThenBehind(): void {
  recall()
  expect(cs().viewing()).toBe(true)
  expect(following()).toBe(false)
  expect(cs().cursor).toEqual(cs().position)
  recall()
}

/** RECALL (behind you, owner 2026-12-21), then VIEW back to first person: the pad's own way home. */
async function recallThenView(): Promise<void> {
  recallHomeThenBehind()
  expect(following()).toBe(true)
  pressView()
  await settle()
}

beforeEach(async () => {
  useWalk.setState({ gravity: false })
  // Past the tour, so VIEW goes back to MAIN (store/viewToggle.ts mainReachable).
  useNewcomer.setState({ record: { seen: [] } })
  await main()
})

afterEach(async () => {
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  if (cs().focus) cs().clearFocus()
})

describe('EARTH from the compass in MAIN (owner phone test of #1230)', () => {
  it('arrives at 2^52, not at TERRAIN\'s 2^0', async () => {
    expect(useTerrain.getState().active).toBe(true)
    expect(cs().walking).toBe(true)
    expect(cs().scaleExp).toBe(0)
    viewEarth()
    await settle()
    expect(cs().focus?.label).toBe('EARTH')
    expect(useTerrain.getState().active).toBe(false)
    expect(cs().scaleExp).toBe(EARTH_SCALE_EXP)
  })

  it('RECALL then VIEW from EARTH: back in MAIN at TERRAIN\'s 2^0', async () => {
    viewEarth()
    await settle()
    await recallThenView()
    expect(currentPadMode()).toBe('terrain')
    expect(cs().scaleExp).toBe(0)
  })

  it('a view that names no zoom (VIEW AT) gets the zoom from before TERRAIN back, as it always did', async () => {
    await main(10)
    expect(cs().scaleExp).toBe(0)
    cs().viewAt({ x: 5000n, y: 6000n, z: 7000n }, 0, 'SOMEWHERE')
    await settle()
    expect(useTerrain.getState().active).toBe(false)
    expect(cs().scaleExp).toBe(10)
  })
})

describe('RECALL from a far look (owner, 2026-12-11: "recall from a far look like earth brings you home at the zoom you had before the look, the way X does")', () => {
  /** A VIEW opened from first person next is at `zoom`: what GO gives back as it closes. */
  function zoomNext(zoom: number): void {
    pressView()
    openFreeView()
    expect(cs().viewing()).toBe(true)
    expect(cs().scaleExp).toBe(zoom)
  }

  /** VIEW from MAIN at `zoom` (VIEW opens at the zoom from before TERRAIN). */
  async function viewAtZoom(zoom: number): Promise<void> {
    await main(zoom)
    openFreeView()
    await settle()
    expect(cs().viewing()).toBe(true)
    expect(cs().scaleExp).toBe(zoom)
  }

  it('EARTH, then RECALL: home at the zoom from before EARTH, the same one X goes back to', async () => {
    await viewAtZoom(3)
    viewEarth()
    await settle()
    expect(cs().scaleExp).toBe(EARTH_SCALE_EXP)
    expect(cs().farLook).toBe(3)
    recall()
    // The cursor home first, VIEW staying, at the zoom from before EARTH (owner, 2026-12-27).
    expect(cs().viewing()).toBe(true)
    expect(cs().scaleExp).toBe(3)
    recall()
    // Behind you, in GO, at its 2^0 (owner, 2026-12-21); the zoom from before EARTH is the one VIEW opens at next.
    expect(following()).toBe(true)
    expect(cs().scaleExp).toBe(0)
    zoomNext(3)
    expect(cs().farLook).toBeNull()
    expect(cs().cursor).toEqual(cs().position)
  })

  it('a look that keeps the zoom inside a far look (a globe tap at EARTH) is still one: RECALL comes home at the earlier zoom', async () => {
    await viewAtZoom(3)
    viewEarth()
    await settle()
    cs().viewAt({ x: 5000n, y: 6000n, z: 7000n }, 0, 'EARTH · A PLACE')
    expect(cs().scaleExp).toBe(EARTH_SCALE_EXP)
    recallHomeThenBehind()
    expect(following()).toBe(true)
    zoomNext(3)
  })

  it('a zoom by hand in VIEW, then EARTH, then RECALL: home at the hand zoom, the zoom you had before the look', async () => {
    await viewAtZoom(3)
    cs().adjustScale(4)
    viewEarth()
    await settle()
    expect(cs().farLook).toBe(7)
    recallHomeThenBehind()
    expect(following()).toBe(true)
    zoomNext(7)
  })

  it('a zoom by hand in VIEW, then RECALL: the zoom you are at stays', async () => {
    await viewAtZoom(3)
    cs().adjustScale(4)
    expect(cs().scaleExp).toBe(7)
    expect(cs().farLook).toBeNull()
    recall()
    expect(following()).toBe(true)
    zoomNext(7)
  })

  it('a look that keeps the zoom (a SCANNED PLACE), then RECALL: the zoom you are at stays', async () => {
    await viewAtZoom(3)
    cs().adjustScale(2)
    cs().viewAt({ x: 5000n, y: 6000n, z: 7000n }, 0, 'SCANNED PLACE')
    expect(cs().farLook).toBeNull()
    recallHomeThenBehind()
    expect(following()).toBe(true)
    zoomNext(5)
  })
})

describe('EARTH and back with a fresh identity that spawned in ideaspace, nothing done (owner phone test of #1230)', () => {
  let pubkey = ''
  beforeEach(async () => {
    if (useTerrain.getState().active) await useTerrain.getState().exit()
    let sk: Uint8Array
    do { sk = generateSecretKey(); pubkey = getPublicKey(sk) } while (spawnPlane(pubkey) !== 1)
    await cs().useNsec(nip19.nsecEncode(sk))
    expect(cs().identity.pubkey).toBe(pubkey)
    await main()
  })

  it('starts in its own plane, with no events and its spawn\'s mark drawn', () => {
    expect(cs().events).toHaveLength(0)
    expect(cs().plane).toBe(1)
    expect(cs().anchorPlane).toBe(1)
    expect(spawnMarkDrawn(pubkey, cs().anchorPlane, cs().scaleExp)).toBe(true)
  })

  it('from MAIN: EARTH is shown in dataspace, and the plane you lined up stays ideaspace', async () => {
    viewEarth()
    await settle()
    expect(cs().anchorPlane).toBe(0)
    expect(cs().plane).toBe(1)
    expect(spawnMarkDrawn(pubkey, cs().anchorPlane, cs().scaleExp)).toBe(false)
  })

  it('RECALL brings the scene back to ideaspace at the zoom from before EARTH, the spawn\'s mark drawn; VIEW back to MAIN keeps it', async () => {
    viewEarth()
    await settle()
    recallHomeThenBehind()
    // Home in ideaspace, and EARTH was a far look: at the zoom from before it, TERRAIN's 2^0 (owner, 2026-12-11).
    expect(following()).toBe(true)
    expect(cs().anchorPlane).toBe(1)
    expect(cs().scaleExp).toBe(0)
    expect(spawnMarkDrawn(pubkey, cs().anchorPlane, cs().scaleExp)).toBe(true)
    pressView()
    await settle()
    expect(currentPadMode()).toBe('terrain')
    expect(cs().anchorPlane).toBe(1)
    expect(cs().scaleExp).toBe(0)
    expect(spawnMarkDrawn(pubkey, cs().anchorPlane, cs().scaleExp)).toBe(true)
  })
})
