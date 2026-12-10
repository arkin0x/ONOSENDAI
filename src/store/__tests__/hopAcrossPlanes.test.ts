/**
 * hopAcrossPlanes.test.ts - HOP HERE across planes (owner, 2026-12-06: "it looks like youve disabled hopping to other
 * planes. this is a mistake. how would we ever switch planes if we cant hop between them?"). In your own VIEW, P turns
 * the view to the other plane, and HOP HERE (the button or Enter held) hops to the cursor in the plane the view shows:
 * the hop's destination carries that plane bit, so it is a cross-plane hop, priced and proved for that plane
 * (CYBERSPACE_V2 8.7.1 step 2: "verifiers MUST support hops where plane1 != plane2"; K from the destination's plane bit,
 * 5.2). The cursor on your avatar in the other plane is a plane switch. History and someone else's view still refuse.
 * Nothing reaches the network: the proof worker, the relays and the chain look are mocked.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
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

interface Posted { id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint }; plane: number; prevEventId: string }
const posted: Posted[] = []
vi.mock('../../lib/relay', () => ({
  publish: vi.fn(async () => ({ ok: true })),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig() as object),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
}))
vi.mock('../../lib/workers', async (orig) => ({
  ...(await orig() as object),
  postProof: (m: Posted) => { posted.push(m) },
  cancelProof: () => {},
}))

import { estimateHopCost } from 'cyberspace-core'
import { hopHome, hopLinedUp, hopPlane, MAX_COMPUTE_HEIGHT, useCyberspace } from '../useCyberspace'
import { currentPadMode, switchMode } from '../padMode'
import { nextAction, nextActionFor, offerNeed } from '../useOffer'
import { HOP_HOLD_MS, HOP_REFUSAL_WORDS, hopRefusal, resetHopHold, startHopHold, useHopHold } from '../hopHold'
import { placeSpawn } from '../fixtures/placeSpawn'
import { provedFor } from '../fixtures/provedHop'
import * as proofCapability from '../../lib/proofCapability'
import { moveDirection } from '../../lib/moves'
import { useCalibration } from '../../lib/calibration'
import { planeOnShow } from '../../hooks/usePlaneToggle'

const S = () => useCyberspace.getState()
const otherOf = (p: number): 0 | 1 => (p === 0 ? 1 : 0)

/** VIEW, the cursor one step right, then P: the view turned to the other plane. */
function viewOtherPlane(step = true): 0 | 1 {
  switchMode('view')
  if (step) S().moveCursor(moveDirection(S().axes(), 'right'))
  const other = otherOf(S().headPlane)
  S().togglePlane()
  expect(S().anchorPlane).toBe(other)
  // P in VIEW turns only the view: the plane lined up at your head is untouched until the hop goes.
  expect(S().plane).toBe(S().headPlane)
  return other
}

/** The full bar, with fake timers, and the commit's waits let run. */
async function fillBar(): Promise<void> {
  vi.useFakeTimers()
  expect(startHopHold()).toBe(true)
  expect(useHopHold.getState().phase).toBe('holding')
  vi.advanceTimersByTime(HOP_HOLD_MS + 10)
  vi.useRealTimers()
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

beforeEach(async () => {
  posted.length = 0
  S().cancel()
  S().clearFocus()
  useCyberspace.setState({ proof: { ...S().proof, status: 'idle', message: null }, plane: S().headPlane, anchorPlane: S().headPlane })
  await placeSpawn()
})

afterEach(() => { resetHopHold(); vi.useRealTimers(); S().cancel() })

describe('HOP HERE with the view on the other plane', () => {
  it('is not refused, and the old plane refusal is gone', () => {
    viewOtherPlane()
    expect(hopHome(S())).toBe(true)
    expect(hopRefusal()).toBeNull()
    expect(Object.keys(HOP_REFUSAL_WORDS)).not.toContain('plane')
    vi.useFakeTimers()
    expect(startHopHold()).toBe(true)
    expect(useHopHold.getState()).toMatchObject({ phase: 'holding', route: 'free', refusal: null })
  })

  it('the planned action and the proof carry the viewed plane\'s bit', async () => {
    const other = viewOtherPlane()
    const aimed = { ...S().cursor }
    expect(hopPlane(S())).toBe(other)
    expect(nextAction()).toMatchObject({ action: 'hop', cursorKey: `${aimed.x}:${aimed.y}:${aimed.z}:${other}` })
    await fillBar()
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ mode: 'hop', to: aimed, plane: other })
    // The plane goes with the request; the lined-up plane waits for the landing. VIEW stays, still on that plane.
    expect(S().pendingPlane).toBe(other)
    expect(S().plane).toBe(S().headPlane)
    expect(S().anchorPlane).toBe(other)
    expect(currentPadMode()).toBe('view')
  })

  it('the cost and the route are worked out for the cross-plane hop', async () => {
    const other = viewOtherPlane()
    const cal = useCalibration.getState()
    // The same answer as the pure route for the other plane, never the head's.
    const want = nextActionFor(S().position, S().cursor, other, cal.hopHeight, cal.sidestepHeight, S().cloud.limits, Infinity, S().headPlane)
    expect(nextAction()?.cursorKey).toBe(want?.cursorKey)
    // A cursor far past this machine's ceiling: the offer (HOSAKA's card) and the route are for the viewed plane too.
    const far = { ...S().cursor, x: S().cursor.x ^ (1n << 70n) }
    useCyberspace.setState({ cursor: far })
    expect(estimateHopCost(S().position.x, S().position.y, S().position.z, far.x, far.y, far.z, other, Math.min(MAX_COMPUTE_HEIGHT, cal.hopHeight)).exceedsLimit).toBe(true)
    const need = offerNeed()
    expect(need?.cursorKey).toBe(`${far.x}:${far.y}:${far.z}:${other}`)
    expect(nextAction()?.cursorKey).toBe(`${far.x}:${far.y}:${far.z}:${other}`)
    // The route's first step (local, cloud off) is proved in the viewed plane, which the route carries.
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, mode: 'off' } })
    await S().commit()
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    expect(posted.length).toBeGreaterThan(0)
    expect(posted[0].plane).toBe(other)
    expect(S().plan).toMatchObject({ plane: other, view: true })
    expect(S().pendingPlane).toBe(other)
    expect(S().plane).toBe(S().headPlane)
  })

  it('the same X, Y and Z in the other plane is a plane switch, not "move the cursor off your avatar"', async () => {
    const other = viewOtherPlane(false)
    const at = { ...S().position }
    expect(S().cursor).toEqual(at)
    expect(hopLinedUp(S())).toBe(true)
    expect(hopRefusal()).toBeNull()
    expect(nextAction()).toMatchObject({ action: 'hop', step: { kind: 'hop', maxHeight: 0, source: 'local' } })
    await fillBar()
    expect(useHopHold.getState().refusal).toBeNull()
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ mode: 'hop', from: at, to: at, plane: other })
  })

  it('the cursor on your avatar in your own plane is still refused', () => {
    switchMode('view')
    expect(hopRefusal()).toBe('home')
  })

  it('after the commit lands, the head is in the viewed plane, VIEW stays and the compass reads the new plane', async () => {
    const other = viewOtherPlane()
    const aimed = { ...S().cursor }
    await fillBar()
    expect(posted).toHaveLength(1)
    const req = posted[0]
    await S().applyProofMessage({ type: 'done', id: req.id, mode: 'hop', elapsedMs: 1, ...provedFor(req, S().events), terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1, prevEventId: S().prevEventId })
    expect(S().proof.status).toBe('done')
    expect(S().position).toEqual(aimed)
    expect(S().headPlane).toBe(other)
    expect(S().plane).toBe(other)
    expect(S().anchorPlane).toBe(other)
    expect(planeOnShow(S())).toBe(other)
    expect(currentPadMode()).toBe('view')
    // The signed hop's C is in the new plane: its lowest bit is the plane bit.
    const head = S().events[S().events.length - 1]
    const c = head.tags.find((t) => t[0] === 'C')?.[1]
    expect(c && (BigInt(`0x${c}`) & 1n)).toBe(BigInt(other))
    // Back in MAIN, the scene shows the plane you now stand in.
    S().clearFocus()
    expect(planeOnShow(S())).toBe(other)
  })

  it('turning the view back while held ends the hold with nothing sent', () => {
    viewOtherPlane()
    vi.useFakeTimers()
    expect(startHopHold()).toBe(true)
    S().togglePlane()
    expect(useHopHold.getState().phase).toBeNull()
    vi.advanceTimersByTime(HOP_HOLD_MS * 2)
    expect(posted).toEqual([])
  })

  it('P in VIEW waits for a HOSAKA job HOP HERE started from this VIEW, not for one from your head', () => {
    switchMode('view')
    const head = S().headPlane
    const job = { ...S().cloud, status: 'quoting' as const, quote: {} as never }
    // A job from your head: its route carries its own plane, so the view turns freely.
    useCyberspace.setState({ cloud: job, plan: { status: 'funding', awaiting: null, plane: head } as never })
    S().togglePlane({ quiet: true })
    expect(S().anchorPlane).toBe(otherOf(head))
    S().togglePlane({ quiet: true })
    expect(S().anchorPlane).toBe(head)
    // A route started from this VIEW: the plane on screen is the plane it lands in, so P waits.
    useCyberspace.setState({ plan: { status: 'funding', awaiting: null, plane: head, view: true } as never })
    S().togglePlane({ quiet: true })
    expect(S().anchorPlane).toBe(head)
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'idle', quote: null }, plan: null })
    S().togglePlane({ quiet: true })
    expect(S().anchorPlane).toBe(otherOf(head))
  })

  describe('a refused move from VIEW leaves the lined-up plane as it was (review of #1163)', () => {
    /** VIEW turned to the other plane, a hop sent; then `refuse` ends it; then P back and MAIN. */
    async function refusedThenMain(refuse: (req: Posted | undefined) => Promise<void> | void, sent = true): Promise<void> {
      const head = S().headPlane
      viewOtherPlane()
      await S().commit()
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
      expect(posted.length).toBe(sent ? 1 : 0)
      await refuse(posted[0])
      // Nothing landed, and nothing was lined up meanwhile.
      expect(S().headPlane).toBe(head)
      expect(S().plane).toBe(head)
      S().togglePlane()
      expect(S().anchorPlane).toBe(head)
      S().clearFocus()
      expect(S().atHead()).toBe(true)
      expect(S().plane).toBe(head)
      expect(S().anchorPlane).toBe(head)
      expect(planeOnShow(S())).toBe(head)
      // MAIN's next move is in the plane you stand in: nothing cross-plane lined up.
      useCyberspace.setState({ cursor: { ...S().position, x: S().position.x + 1n } })
      expect(nextAction()?.cursorKey.endsWith(`:${head}`)).toBe(true)
    }

    it('the proof fails', async () => {
      await refusedThenMain(async (req) => {
        await S().applyProofMessage({ type: 'error', id: req!.id, message: 'boom', elapsedMs: 1 } as never)
        expect(S().proof.status).not.toBe('computing')
      })
    })

    it('the signed hop is refused (its proof does not verify)', async () => {
      await refusedThenMain(async (req) => {
        await S().applyProofMessage({ type: 'done', id: req!.id, mode: 'hop', elapsedMs: 1, proofHash: 'dd'.repeat(32), terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1, prevEventId: S().prevEventId })
        expect(S().events.some((e) => e.tags.some((t) => t[0] === 'proof' && t[1] === 'dd'.repeat(32)))).toBe(false)
      })
    })

    it('the move is stopped (X)', async () => {
      await refusedThenMain(() => { S().cancel() })
    })

    it('this browser cannot compute the proof (capability refusal)', async () => {
      const issue = vi.spyOn(proofCapability, 'movementCapabilityIssue').mockReturnValue('This browser cannot compute this proof (BigInt limit): try a nearer cursor, or Chrome.')
      try {
        await refusedThenMain(() => { expect(S().proof.status).toBe('infeasible') }, false)
      } finally { issue.mockRestore() }
    })
  })

  it('history and someone else\'s view still refuse', () => {
    viewOtherPlane()
    useCyberspace.setState({ exploreIndex: 0 })
    expect(hopRefusal()).toBe('none')
    useCyberspace.setState({ exploreIndex: null, spectate: { pubkey: 'x' } as never })
    expect(hopRefusal()).toBe('none')
    useCyberspace.setState({ spectate: null })
  })

  it('the old plane refusal\'s words appear nowhere in the app', () => {
    const root = join(__dirname, '..', '..')
    const hits: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) { if (name !== '__tests__' && name !== 'node_modules') walk(p); continue }
        if (!/\.(ts|tsx|css)$/.test(name)) continue
        const text = readFileSync(p, 'utf8')
        if (text.includes('THE VIEW LOOKS AT THE OTHER PLANE') || text.includes('flip back (P) to hop') || text.includes('P TO FLIP BACK')) hits.push(p)
      }
    }
    walk(root)
    expect(hits).toEqual([])
  })
})
