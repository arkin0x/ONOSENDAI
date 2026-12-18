/**
 * planeSwitchMatrix.test.ts - the plane switched (togglePlane, the P key and
 * the D-SPACE / I-SPACE button) in every context the app offers one, with the
 * stores that follow the plane loaded: it never throws, never logs an error,
 * and lands where the context says (arkinox, 2026-11-29: "switching planes
 * can cause crashes").
 *
 * Each context is switched once, then 50 times in a row. A switch is only
 * ever for looking (owner, 2026-11-29, ruling B): nothing is queued, proved,
 * signed or published, and your own head's plane (headPlane) never moves. The
 * next move lands in the plane on screen (the WALK case checks that).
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

import { postProof } from '../../lib/workers'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useTerrain, terrainSession, syncTerrain } from '../useTerrain'
import { useHyperspace, viewHyperspace } from '../useHyperspace'
import { enterWalk, leaveWalk, switchMode } from '../padMode'
import { placeSpawn } from '../fixtures/placeSpawn'
import { useBuilder } from '../useBuilder'
import { useScan } from '../useScan'
import { useWorkshop } from '../useWorkshop'

const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))
const cs = () => useCyberspace.getState()
const EARTH = { x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }

/** viewEarth (hud/HyperspacePanel.tsx), without the panel's imports. */
function viewEarth(): void {
  cs().setPlane(0)
  viewHyperspace(EARTH, 0, 'EARTH', 52, null)
}

let errors: unknown[][] = []
let spy: ReturnType<typeof vi.spyOn> | null = null

beforeEach(async () => {
  errors = []
  spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { errors.push(a) })
  await placeSpawn()
  useWalk.setState({ gravity: false })
})

afterEach(async () => {
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  if (cs().walking) leaveWalk()
  const s = cs()
  if (s.spectate) s.endSpectate()
  if (s.focus) s.clearFocus()
  if (s.exploreIndex !== null) s.explore(null)
  useCyberspace.setState({ transit: null, proof: { ...cs().proof, status: 'idle' } })
  if (cs().plane !== cs().headPlane || cs().anchorPlane !== cs().headPlane) cs().setPlane(cs().headPlane)
  spy?.mockRestore()
})

/** Switch once, then 50 more: no throw, no error logged, the head's plane untouched. Returns the shown plane after the single switch. */
async function exercise(): Promise<{ shownBefore: number; shownAfterOne: number }> {
  const head = cs().headPlane
  const shown = (): number => (cs().atHead() ? cs().plane : cs().anchorPlane)
  const shownBefore = shown()
  expect(() => cs().togglePlane()).not.toThrow()
  await settle()
  const shownAfterOne = shown()
  for (let i = 0; i < 50; i++) expect(() => cs().togglePlane()).not.toThrow()
  await settle(60)
  expect(cs().headPlane).toBe(head)
  expect([0, 1]).toContain(cs().plane)
  expect([0, 1]).toContain(cs().anchorPlane)
  expect(errors).toEqual([])
  return { shownBefore, shownAfterOne }
}

describe('the plane switched in every context', () => {
  it('at your head, HOP, at every zoom', async () => {
    for (const scaleExp of [0, 10, 52, 84]) {
      useCyberspace.setState({ scaleExp })
      const r = await exercise()
      expect(r.shownAfterOne).toBe(1 - r.shownBefore)
    }
    useCyberspace.setState({ scaleExp: 0 })
  })

  it('viewing EARTH: the planet\'s plane flips with the view, once and 50 times', async () => {
    viewEarth()
    expect(cs().anchorPlane).toBe(0)
    const r = await exercise()
    expect(r.shownBefore).toBe(0)
    expect(r.shownAfterOne).toBe(1)
    // 51 switches from dataspace: ideaspace, the view's alone.
    expect(cs().anchorPlane).toBe(1)
    expect(cs().focus?.plane).toBe(1)
    expect(cs().focus?.label).toBe('EARTH')
  })

  it('viewing EARTH from ideaspace, switched in the same task EARTH was pressed', async () => {
    cs().setPlane(1)
    viewEarth()
    cs().togglePlane()
    expect(cs().anchorPlane).toBe(1)
    await exercise()
    expect(useHyperspace.getState().viewOwned).toBe(true)
  })

  it('mid-proof: refused, nothing changes', async () => {
    useCyberspace.setState({ proof: { ...cs().proof, status: 'computing' } })
    const r = await exercise()
    expect(r.shownAfterOne).toBe(r.shownBefore)
  })

  it('in a free view (VIEW): the view\'s plane flips, the head\'s stays', async () => {
    const p = cs().position
    cs().viewAt({ ...p, x: p.x + 500n }, cs().headPlane, 'PROBE')
    const r = await exercise()
    expect(r.shownAfterOne).toBe(1 - r.shownBefore)
  })

  it('spectating someone: the view shows the other plane at the same spot, your own plane untouched', async () => {
    const lined = cs().plane
    cs().beginSpectate('ab'.repeat(32))
    const r = await exercise()
    expect(r.shownAfterOne).toBe(1 - r.shownBefore)
    expect(cs().plane).toBe(lined)
  })

  it('in history (the explore index): the view flips, your own plane untouched', async () => {
    const lined = cs().plane
    cs().explore(0)
    // A chain of one action has no history: explore(0) is its head, where the switch is yours.
    const inHistory = cs().exploreIndex !== null
    await exercise()
    if (inHistory) expect(cs().plane).toBe(lined)
  })

  it('during a hyperspace ride (in transit)', async () => {
    useCyberspace.setState({ transit: { stage: 'boarded', enterEventId: 'e'.repeat(64), enterCoordHex: '0'.repeat(64) } as never })
    await exercise()
  })

  it('in WALK, gravity on and off: a switch queues and proves nothing; the next step lands in the plane on screen', async () => {
    for (const gravity of [false, true]) {
      useWalk.setState({ gravity })
      enterWalk({ noFall: true })
      expect(cs().walking).toBe(true)
      vi.mocked(postProof).mockClear()
      await exercise()
      expect(useWalk.getState().queue).toEqual([])
      expect(useWalk.getState().behind).toBe(0)
      expect(postProof).not.toHaveBeenCalled()
      if (!gravity) {
        const shown = cs().plane
        useWalk.getState().press('right')
        useWalk.getState().settle()
        await vi.waitFor(() => expect(postProof).toHaveBeenCalledTimes(1))
        expect(vi.mocked(postProof).mock.calls[0][0]).toMatchObject({ plane: shown })
        // That step's proof never lands here: the first way out waits for it (movement anchoring), the second leaves now.
        leaveWalk()
        expect(cs().walking).toBe(true)
      }
      leaveWalk()
      useCyberspace.setState({ proof: { ...cs().proof, status: 'idle' } })
    }
  })

  it('in TERRAIN: the field follows the plane on screen, and a switch queues nothing', async () => {
    await useTerrain.getState().enter()
    await syncTerrain()
    const plane0 = terrainSession?.plane
    vi.mocked(postProof).mockClear()
    await exercise()
    await syncTerrain()
    expect(terrainSession).not.toBeNull()
    // The field is the plane on screen's: the next block mined or placed is there.
    expect(terrainSession!.plane).toBe(cs().anchorPlane)
    expect(plane0).toBeDefined()
    expect(useWalk.getState().queue).toEqual([])
    expect(postProof).not.toHaveBeenCalled()
  })

  it('in BUILD: the plane you build in flips, the head\'s stays', async () => {
    useBuilder.getState().enter('build')
    expect(useBuilder.getState().active).toBe(true)
    const r = await exercise()
    expect(r.shownAfterOne).toBe(1 - r.shownBefore)
    useBuilder.getState().exit()
  })

  it('in SCAN', async () => {
    switchMode('view')
    useScan.getState().enter()
    await exercise()
    useScan.getState().exit()
  })

  it('with the workshop open', async () => {
    useWorkshop.getState().openWorkshop()
    await exercise()
    useWorkshop.setState({ open: false })
  })

  it('switching modes and planes interleaved', async () => {
    for (const mode of ['view', 'walk', 'hop', 'view', 'hop'] as const) {
      switchMode(mode)
      await exercise()
    }
  })
})

describe('the plane switched around the chain and the identity', () => {
  it('while the chain catches up, and as the caught-up head is shown', async () => {
    const pubkey = cs().identity.pubkey
    cs().setChainCatchUp({ pubkey, got: 3, total: 40, stuck: false, headId: null })
    await exercise()
    cs().setChainCatchUp(null)
    await exercise()
  })

  it('during an identity switch, the switch not yet finished', async () => {
    const was = cs().identity.pubkey
    const switching = cs().useNewKey()
    for (let i = 0; i < 20; i++) { expect(() => cs().togglePlane()).not.toThrow(); await settle(2) }
    await switching
    expect(cs().identity.pubkey).not.toBe(was)
    await placeSpawn()
    await exercise()
  })
})
