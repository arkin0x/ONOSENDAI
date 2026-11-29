/**
 * walkPlaneSwitch.test.ts - in WALK the scene shows the plane you are in
 * (2026-11-29, the plane-switch crash sweep: a walk ended with you in
 * ideaspace and the scene in dataspace).
 *
 * A switch at your head used to line up the other plane and show it at once,
 * the way it does in HOP, where COMMIT then takes you there. WALK has no
 * COMMIT: you stayed where you were in the plane you left, the scene showed
 * the other one, and the next step went into it without a word. Now the
 * switch is a step of the walk's own: a hop to the same cell in the other
 * plane, shown at once like every press, and once it lands you are in the
 * plane on screen. A step that does not land, or leaving WALK before it
 * does, puts the scene back in the plane you are in. WALK starts in it too.
 *
 * History shows every action in the plane it was taken in, as spectating
 * shows someone else's: the switch there changes nothing (it used to set the
 * plane RETURN comes back to, once, with the button reading the same).
 */
import { provedFor } from '../fixtures/provedHop'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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

const posted: Array<{ id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint }; plane: 0 | 1; maxComputeHeight: number }> = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: (typeof posted)[number]) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
  PROOF_WORKER_FAILED_MESSAGE: 'The proof worker could not run.',
}))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => 20 }
})

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useCalibration } from '../../lib/calibration'

const cs = () => useCyberspace.getState()

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}

/** Land the newest proof. */
async function land(): Promise<void> {
  await cs().applyProofMessage(done(posted[posted.length - 1]))
}

/** The plane on screen, and the one you are in. */
const planes = (): { shown: number; lined: number; head: number } => ({ shown: cs().anchorPlane, lined: cs().plane, head: cs().headPlane })

describe('a plane switch in WALK', () => {
  beforeEach(async () => {
    posted.length = 0
    useWalk.getState().exit()
    useWalk.setState({ gravity: false })
    useCyberspace.setState({ cloudPrefs: { ...cs().cloudPrefs, mode: 'off' } })
    if (cs().exploreIndex !== null) cs().explore(null)
    await cs().respawn()
    cs().cancel()
    useCalibration.setState({ cantorMsByHeight: undefined })
    useWalk.getState().enter()
    expect(cs().walking).toBe(true)
  })

  it('is a step to the same cell in the other plane, shown at once; once it lands you are in the plane on screen', async () => {
    const at = { ...cs().position }
    const was = cs().headPlane
    cs().togglePlane()
    // Shown at once, like every press.
    expect(cs().anchorPlane).toBe(1 - was)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(at)
    expect(posted[0].to).toEqual(at)
    expect(posted[0].plane).toBe(1 - was)
    await land()
    await vi.waitFor(() => expect(useWalk.getState().behind).toBe(0))
    expect(planes()).toEqual({ shown: 1 - was, lined: 1 - was, head: 1 - was })
    expect(cs().position).toEqual(at)
    expect(cs().walking).toBe(true)
  })

  it('the next step after it is taken in the new plane, from where you are', async () => {
    const was = cs().headPlane
    cs().togglePlane()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await land()
    await vi.waitFor(() => expect(useWalk.getState().behind).toBe(0))
    useWalk.getState().press('right')
    useWalk.getState().settle()
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].plane).toBe(1 - was)
    await land()
    expect(planes()).toEqual({ shown: 1 - was, lined: 1 - was, head: 1 - was })
  })

  it('a switch that does not land stops the walk and puts the scene back in the plane you are in', async () => {
    const was = cs().headPlane
    cs().togglePlane()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await cs().applyProofMessage({ type: 'error', id: posted[0].id, message: 'no', elapsedMs: 1 })
    await vi.waitFor(() => expect(useWalk.getState().behind).toBe(0))
    expect(planes()).toEqual({ shown: was, lined: was, head: was })
  })

  it('leaving WALK before it lands puts the scene back in the plane you are in', async () => {
    const was = cs().headPlane
    cs().togglePlane()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    useWalk.getState().exit()
    expect(cs().walking).toBe(false)
    expect(planes()).toEqual({ shown: was, lined: was, head: was })
  })

  it('WALK starts in the plane you are in, even with the other one lined up in HOP', () => {
    useWalk.getState().exit()
    const was = cs().headPlane
    cs().togglePlane()
    expect(planes()).toEqual({ shown: 1 - was, lined: 1 - was, head: was })
    useWalk.getState().enter()
    expect(planes()).toEqual({ shown: was, lined: was, head: was })
  })

  it('never ends with you in one plane and the scene in the other, however fast it is switched', async () => {
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < 7; i++) cs().togglePlane()
      for (let n = 0; n < 4; n++) {
        await new Promise((r) => setTimeout(r, 5))
        if (cs().proof.status !== 'computing' || posted.length === 0) break
        await land()
      }
      await vi.waitFor(() => expect(useWalk.getState().behind).toBe(0))
      expect(cs().anchorPlane).toBe(cs().headPlane)
      expect(cs().plane).toBe(cs().headPlane)
    }
  })
})

describe('a plane switch in history', () => {
  it('changes nothing: the plane on screen is the one each action was taken in', async () => {
    // Two actions, so the first is history: the spawn and one step.
    await cs().respawn()
    posted.length = 0
    useWalk.getState().enter()
    useWalk.getState().press('right')
    useWalk.getState().settle()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await land()
    useWalk.getState().exit()
    cs().explore(0)
    expect(cs().exploreIndex).toBe(0)
    const before = { plane: cs().plane, anchorPlane: cs().anchorPlane }
    for (let i = 0; i < 3; i++) {
      cs().togglePlane()
      expect({ plane: cs().plane, anchorPlane: cs().anchorPlane }).toEqual(before)
    }
    cs().explore(null)
  })
})
