/**
 * earthFromMain.test.ts - the compass's EARTH pressed in MAIN (TERRAIN, walking), from the owner's phone test of #1230
 * (2026-12-11):
 *
 * - "3D compass > Earth brings me to Earth but leaves the zoom at 2^0; it must bring me to 2^52." EARTH's view ends the
 *   walk, and TERRAIN closing with it put its own zoom back over EARTH's (store/useTerrain.ts). A view that takes the
 *   scene keeps its zoom; leaving the view goes back to TERRAIN's.
 * - "I had not taken any actions, and my chain chip showed nothing. pressing Earth and then returning made my spawn
 *   point marker disappear." From MAIN, EARTH lined up dataspace itself (hud/HyperspacePanel.tsx viewEarth), so an
 *   identity that spawned in ideaspace came back to dataspace, where its spawn's mark is not drawn (scene/SpawnMarker.tsx
 *   draws it only in its own plane). Now the planet's plane is the view's alone, as it always was in VIEW.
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
import { viewToAvatar } from '../padMode'

const cs = () => useCyberspace.getState()
const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

beforeEach(async () => {
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ scaleExp: 0 })
  // MAIN: TERRAIN, walking at your head, at TERRAIN's zoom.
  await useTerrain.getState().enter()
  await settle()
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

  it('leaving EARTH\'s view goes back to TERRAIN\'s zoom', async () => {
    viewEarth()
    await settle()
    cs().clearFocus()
    expect(cs().scaleExp).toBe(0)
  })
})

describe('EARTH and back, lined up in ideaspace with nothing done (owner phone test of #1230)', () => {
  beforeEach(async () => {
    // As an identity that spawned in ideaspace starts: lined up there, at its spawn, no events.
    if (useTerrain.getState().active) await useTerrain.getState().exit()
    cs().setPlane(1)
    await useTerrain.getState().enter()
    await settle()
  })
  afterEach(() => { if (cs().plane !== 0) cs().setPlane(0) })

  it('from MAIN: EARTH is shown in dataspace, and the plane you lined up stays ideaspace', async () => {
    expect(cs().events).toHaveLength(0)
    expect(cs().plane).toBe(1)
    expect(cs().anchorPlane).toBe(1)
    viewEarth()
    await settle()
    expect(cs().anchorPlane).toBe(0)
    expect(cs().plane).toBe(1)
  })

  it('back from EARTH (RECALL, or out of the view), the scene is in ideaspace again, where the spawn\'s mark is drawn', async () => {
    viewEarth()
    await settle()
    viewToAvatar()
    expect(cs().anchorPlane).toBe(1)
    cs().clearFocus()
    expect(cs().anchorPlane).toBe(1)
  })
})
