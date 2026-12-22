/**
 * portals.test.ts - entering a portal (store/usePortals.ts; DECK-0003 §1.20,
 * §3.6): which portals are watched, stepping in versus passing beside, never
 * while watching someone, in history or in a free VIEW, ENTER as an ordinary
 * HOP through COMMIT (the proof is requested from the worker, mocked here,
 * and nothing is signed until it comes back), and the RETURN PORTAL that
 * arriving offers, which lines up the next portal placed to lead back.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

// Hoisted: the steady spawn below is read from it as the store loads.
vi.hoisted(() => {
  if (typeof localStorage !== 'undefined') return
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
// The same spawn each run, in the middle of its 2^12 region: a portal leading back is looked for in the region you
// arrived in (usePortals.ts returnCovered), so one placed 2 gibsons away from a random place could be in the next.
import '../../test/steadySpawn'

const posted: Array<{ mode: string; to: { x: bigint; y: bigint; z: bigint }; plane: number }> = []
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig() as object),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
}))
vi.mock('../../lib/workers', async (orig) => ({
  ...(await orig() as object),
  postProof: (m: { mode: string; to: { x: bigint; y: bigint; z: bigint }; plane: number }) => { posted.push(m) },
  cancelProof: () => {},
}))
vi.mock('../../hud/ShardThumb', () => ({ ShardThumb: () => null }))

import { fromPayload, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { placeSpawn } from '../fixtures/placeSpawn'
import { positionHex } from '../../lib/events'
import { portalBoxes, portalTo, readPortalTag, withPortalTag } from '../../lib/portal'
import { cancelPortalSelect, checkPortals, confirmPortalSelect, enterPortal, moveInFlight, portalsAround, resetPortalWatch, returnCovered, setRewalk, usePortals, walkIdle, watchPortals, type WorldPortal } from '../usePortals'
import { beginSelect, draftDestination, endPortalDraft, leadsToItself, portalDraftKey, seedPortalDraft, selectWaits, usePortalDraft } from '../portalDraft'
import { useBuilder } from '../useBuilder'
import { deployPoint } from '../../lib/space'
import { useShards } from '../useShards'
import { makeReturnPortal, portalMeta, portalTitle } from '../../hud/PortalChip'
import { pastedDestination } from '../../hud/deploy/portalCards'
import type { WorldItem } from '../useShards'
import type { Position } from '../../lib/space'
import { useTerrain } from '../useTerrain'

const S = () => useCyberspace.getState()
/** The proof at rest, as the store starts it. */
const IDLE_PROOF = { ...useCyberspace.getState().proof, status: 'idle' as const, message: null }

/** A flat pad, 2 gibsons each way, marked PORTAL. */
function pad(): ShardModel {
  const m = fromPayload({ v: 2, name: 'pad', unit: 0, mode: 'solid', vertices: [[-2, 0, -2], [2, 0, -2], [2, 0, 2], [-2, 0, 2]], colors: [1, 1, 1, 1], faces: [[0, 1, 2], [0, 2, 3]], portal: true }, 'pad')
  return m!
}

/** The portal around a pad hidden at `at`, leading to `to`. */
function portalAt(at: Position, to: Position, key = 'p1'): WorldPortal {
  return { key, at, plane: 0, to: portalTo(positionHex(to, 0), 'Deck'), boxes: portalBoxes(pad(), [], at), mine: true }
}

const off = (p: Position, x: bigint, y: bigint, z: bigint): Position => ({ x: p.x + x, y: p.y + y, z: p.z + z })

/** Put the head (and the cursor) at `p`, as a landing does. */
function landAt(p: Position): void {
  useCyberspace.setState({ position: { ...p }, cursor: { ...p }, anchor: { ...p } })
}

let home: Position
let padAt: Position
let dest: Position

beforeEach(async () => {
  posted.length = 0
  await placeSpawn()
  useWalk.getState().exit()
  S().clearFocus()
  useCyberspace.setState({ spectate: null, exploreIndex: null, proof: IDLE_PROOF, plan: null, plane: 0, headPlane: 0, anchorPlane: 0 })
  resetPortalWatch()
  home = { ...S().position }
  padAt = off(home, 20n, 0n, 0n)
  dest = off(home, 60n, 3n, 9n)
  usePortals.setState({ portals: [portalAt(padAt, dest)] })
  landAt(home)
  checkPortals()
})

describe('which portals are watched', () => {
  const items = (over: Partial<WorldItem>[]): WorldItem[] => over.map((o, i) => ({
    key: `k${i}`, type: 'shard', at: { x: 100n, y: 100n, z: 100n }, plane: 0, height: 4, mine: true, shard: pad(),
    event: { id: 'x', pubkey: 'y', kind: 3330, created_at: 0, content: '', sig: '', tags: [['C', 'c'], ['portal', positionHex({ x: 1n, y: 2n, z: 3n }, 0)]] },
    ...o,
  }) as WorldItem)

  it('a hidden shard whose item names a destination, in your plane, near you', async () => {
    const got = await portalsAround(items([{}]), { x: 110n, y: 100n, z: 100n }, 0)
    expect(got).toHaveLength(1)
    expect(got[0].to.position).toEqual({ x: 1n, y: 2n, z: 3n })
    expect(got[0].boxes[0].thin).toBe('y')
  })

  it('not one with no portal tag (a window leading nowhere), in the other plane, or far off', async () => {
    const noTag = { event: { id: 'x', pubkey: 'y', kind: 3330, created_at: 0, content: '', sig: '', tags: [['C', 'c']] } } as Partial<WorldItem>
    expect(await portalsAround(items([noTag]), { x: 100n, y: 100n, z: 100n }, 0)).toEqual([])
    expect(await portalsAround(items([{ plane: 1 }]), { x: 100n, y: 100n, z: 100n }, 0)).toEqual([])
    expect(await portalsAround(items([{}]), { x: 100n + (1n << 20n), y: 100n, z: 100n }, 0)).toEqual([])
  })
})

describe('stepping in, or passing beside', () => {
  it('a HOP that lands on the pad offers ENTER, with the destination and distance', () => {
    landAt(off(padAt, 0n, 1n, 0n))
    checkPortals()
    const o = usePortals.getState().offer
    expect(o?.to.position).toEqual(dest)
    expect(o?.to.label).toBe('Deck')
    expect(o?.distance).toBeGreaterThan(0n)
  })

  it('a HOP that lands beside the pad offers nothing, and says its name on approach', () => {
    landAt(off(padAt, 3n, 1n, 0n))
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
    expect(usePortals.getState().near?.key).toBe('p1')
  })

  it('a WALK step that jumps across the pad counts; one along its edge does not', () => {
    useCyberspace.setState({ walking: true, cursor: off(padAt, -8n, 1n, 3n) })
    checkPortals()
    useCyberspace.setState({ cursor: off(padAt, 8n, 1n, 3n) })
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
    useCyberspace.setState({ cursor: off(padAt, -8n, 1n, 0n) })
    checkPortals()
    useCyberspace.setState({ cursor: off(padAt, 8n, 1n, 0n) })
    checkPortals()
    expect(usePortals.getState().offer?.key).toBe('p1')
    useCyberspace.setState({ walking: false })
  })

  it('already inside when the portal was first known: nothing until you leave and come back', () => {
    resetPortalWatch()
    landAt(off(padAt, 0n, 1n, 0n))
    usePortals.setState({ portals: [portalAt(padAt, dest)] })
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
    landAt(off(padAt, 5n, 1n, 0n))
    checkPortals()
    landAt(off(padAt, 1n, 1n, 1n))
    checkPortals()
    expect(usePortals.getState().offer?.key).toBe('p1')
  })

  it('wandering off takes the offer away', () => {
    landAt(off(padAt, 0n, 1n, 0n))
    checkPortals()
    expect(usePortals.getState().offer).not.toBeNull()
    landAt(off(padAt, 30n, 1n, 0n))
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
  })
})

describe('never while watching someone, in history or in a free VIEW', () => {
  it('spectating', () => {
    useCyberspace.setState({ spectate: { pubkey: 'b'.repeat(64) } as never })
    landAt(off(padAt, 0n, 1n, 0n))
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
    useCyberspace.setState({ spectate: null })
  })

  it('in your own history', () => {
    useCyberspace.setState({ exploreIndex: 0 })
    landAt(off(padAt, 0n, 1n, 0n))
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
    useCyberspace.setState({ exploreIndex: null })
  })

  it('in a free VIEW, and an offer up when the view starts goes', () => {
    landAt(off(padAt, 0n, 1n, 0n))
    checkPortals()
    expect(usePortals.getState().offer).not.toBeNull()
    S().viewHere()
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
    S().clearFocus()
  })
})

describe('ENTER: an ordinary HOP through COMMIT', () => {
  it('asks the worker for a hop proof to the destination, nothing signed yet, and on landing offers a RETURN PORTAL', async () => {
    const at = off(padAt, 1n, 1n, 0n)
    landAt(at)
    checkPortals()
    const events = S().events.length
    const going = enterPortal()
    await vi.waitFor(() => expect(posted.length).toBe(1))
    expect(posted[0].mode).toBe('hop')
    expect(posted[0].to).toEqual(dest)
    expect(S().events.length).toBe(events)
    expect(usePortals.getState().entering).toBe(true)
    // The proof lands and the head is there (what finishProof does after the signature).
    useCyberspace.setState({ position: { ...dest }, cursor: { ...dest }, proof: IDLE_PROOF, pendingTarget: null })
    await going
    // RETURN PORTAL waits for the portals round the arrival to be indexed (review of #1013).
    await vi.waitFor(() => expect(usePortals.getState().returnOffer).not.toBeNull())
    const s = usePortals.getState()
    expect(s.entering).toBe(false)
    expect(s.offer).toBeNull()
    // The way back leads to the portal you came through, where it is hidden, not where you stood in it.
    expect(s.returnOffer?.to.hex).toBe(positionHex(padAt, 0))
    expect(at).not.toEqual(padAt)
    expect(s.arrival?.at).toEqual(dest)
  })

  it('from WALK: WALK is left for the hop and comes back on landing', async () => {
    const rewalk = vi.fn()
    setRewalk(rewalk)
    useCyberspace.setState({ walking: true, cursor: off(padAt, 0n, 1n, 0n) })
    landAt(off(padAt, 0n, 1n, 0n))
    useCyberspace.setState({ walking: true })
    checkPortals()
    expect(usePortals.getState().offer).not.toBeNull()
    const going = enterPortal()
    await vi.waitFor(() => expect(posted.length).toBe(1))
    expect(S().walking).toBe(false)
    useCyberspace.setState({ position: { ...dest }, cursor: { ...dest }, proof: IDLE_PROOF, pendingTarget: null })
    await going
    expect(rewalk).toHaveBeenCalledTimes(1)
  })

  it('a hop that is refused leaves no return offer', async () => {
    landAt(off(padAt, 0n, 1n, 0n))
    checkPortals()
    const going = enterPortal()
    await vi.waitFor(() => expect(posted.length).toBe(1))
    useCyberspace.setState({ proof: { ...IDLE_PROOF, status: 'infeasible', message: 'no' }, pendingTarget: null })
    await going
    expect(usePortals.getState().entering).toBe(false)
    expect(usePortals.getState().returnOffer).toBeNull()
  })

  it('arriving inside a portal at the far end does not offer it back', async () => {
    const backPad = portalAt(off(dest, 0n, -1n, 0n), padAt, 'p2')
    usePortals.setState({ portals: [portalAt(padAt, dest), backPad] })
    landAt(off(padAt, 0n, 1n, 0n))
    checkPortals()
    const going = enterPortal()
    await vi.waitFor(() => expect(posted.length).toBe(1))
    useCyberspace.setState({ position: { ...dest }, cursor: { ...dest }, proof: IDLE_PROOF, pendingTarget: null })
    checkPortals()
    await going
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
  })
})

describe('a way back: RETURN PORTAL, one way each', () => {
  it('MAKE lines up the next portal placed to lead back; NONE and EDIT seed as they say', () => {
    usePortals.setState({ returnOffer: { to: portalTo(positionHex(padAt, 0)), boxes: [], near: dest, nearPlane: 0 } })
    makeReturnPortal()
    expect(usePortals.getState().returnOffer).toBeNull()
    const key = portalDraftKey({ type: 'shard', shardId: 'pad' })
    seedPortalDraft(key)
    expect(usePortalDraft.getState().source).toBe('return')
    usePortalDraft.getState().set({ label: 'Start' })
    expect(draftDestination()?.hex).toBe(positionHex(padAt, 0))
    expect(draftDestination()?.label).toBe('Start')
    // The same deploy keeps its draft; the next starts clean.
    seedPortalDraft(key)
    expect(usePortalDraft.getState().source).toBe('return')
    seedPortalDraft(portalDraftKey({ type: 'shard', shardId: 'other' }))
    expect(draftDestination()).toBeNull()
    // An EDIT starts from the tag its item has.
    const tags = withPortalTag([['C', 'c'], ['-']], { hex: positionHex(dest, 0), label: 'Deck' })
    seedPortalDraft(portalDraftKey({ type: 'shard', shardId: 'e', edit: { eventId: 'e' } }), tags)
    expect(draftDestination()?.position).toEqual(dest)
  })

  it('two portals that name each other by coordinate are a pair', () => {
    const a = withPortalTag([['C', positionHex(padAt, 0)], ['-']], { hex: positionHex(dest, 0), label: 'Deck' })
    const b = withPortalTag([['C', positionHex(dest, 0)], ['-']], { hex: positionHex(padAt, 0), label: 'Start' })
    expect(readPortalTag(a)?.hex).toBe(b[0][1])
    expect(readPortalTag(b)?.hex).toBe(a[0][1])
  })
})

describe('review of #1013', () => {
  const tags = [['C', 'c'], ['portal', positionHex({ x: 1n, y: 2n, z: 3n }, 0)]]
  const item = (o: Partial<WorldItem>): WorldItem => ({
    key: 'k', type: 'shard', at: { x: 100n, y: 100n, z: 100n }, plane: 0, height: 4, mine: true, shard: pad(),
    event: { id: 'x', pubkey: 'y', kind: 3330, created_at: 0, content: '', sig: '', tags },
    ...o,
  }) as WorldItem

  it('only a 3330 item says where a portal leads: a public object a LIVE LINK places does not', async () => {
    const linked = item({ event: { id: 'x', pubkey: 'y', kind: 33331, created_at: 0, content: '', sig: '', tags } as never })
    expect(await portalsAround([linked], { x: 100n, y: 100n, z: 100n }, 0)).toEqual([])
  })

  it('watched by how near its window is, not its origin', async () => {
    // A frame whose window part sits 6000 gibsons off its own origin (unit 0).
    const me = 'a'.repeat(64)
    const addr = `33331:${me}:w`
    const win = { v: 2, name: 'w', unit: 0, mode: 'solid', vertices: [[-2, 0, -2], [2, 0, -2], [2, 0, 2], [-2, 0, 2]], colors: [1, 1, 1, 1], faces: [[0, 1, 2], [0, 2, 3]], portal: true }
    const frame = { ...fromPayload({ v: 2, name: 'f', unit: 0, mode: 'solid', vertices: [[0, 0, 0]], colors: [1], faces: [], refs: [['a', addr]], parts: [[0, 3000 * 120, 0, 0, 0, 0, 0, 0]], objects: { [addr]: win } }, 'f')!, author: me }
    const far = item({ shard: frame, author: me })
    // By the window, 3000 from the origin: watched.
    expect(await portalsAround([far], { x: 3100n, y: 101n, z: 100n }, 0)).toHaveLength(1)
    // By the origin, 3000 from the window: watched too (within reach of the window).
    expect(await portalsAround([far], { x: 100n, y: 100n, z: 100n }, 0)).toHaveLength(1)
    // 5000 the other way: past the reach of the window, though within reach of the origin.
    expect(await portalsAround([far], { x: 100n - 4090n, y: 100n, z: 100n }, 0)).toEqual([])
  })

  it('no ENTER offered while an automatic route is on its way, and ENTER never takes one over', async () => {
    useCyberspace.setState({ plan: { status: 'running' } as never })
    landAt(off(padAt, 0n, 1n, 0n))
    checkPortals()
    expect(usePortals.getState().offer).toBeNull()
    usePortals.setState({ offer: { key: 'p1', portal: { at: padAt, plane: 0, boxes: [] }, to: portalTo(positionHex(dest, 0)), from: padAt, fromPlane: 0, distance: 1n, eta: { oneHop: true, seconds: 1 } } })
    await enterPortal()
    expect(posted).toEqual([])
    expect(usePortals.getState().entering).toBe(false)
    useCyberspace.setState({ plan: null })
  })

  it('a hop that returns without starting anything ends ENTER at once, and WALK comes back', async () => {
    const rewalk = vi.fn()
    setRewalk(rewalk)
    landAt(off(padAt, 0n, 1n, 0n))
    useCyberspace.setState({ walking: true })
    checkPortals()
    const real = S().hopTo
    // As COMMIT does when a plane switch is held: back at once, nothing started.
    useCyberspace.setState({ hopTo: async () => {} })
    try {
      await enterPortal()
      expect(usePortals.getState().entering).toBe(false)
      expect(rewalk).toHaveBeenCalledTimes(1)
    } finally {
      useCyberspace.setState({ hopTo: real })
    }
  })

  it('a refused hop from WALK turns WALK back on', async () => {
    const rewalk = vi.fn()
    setRewalk(rewalk)
    landAt(off(padAt, 0n, 1n, 0n))
    useCyberspace.setState({ walking: true })
    checkPortals()
    const going = enterPortal()
    await vi.waitFor(() => expect(posted.length).toBe(1))
    useCyberspace.setState({ proof: { ...IDLE_PROOF, status: 'infeasible', message: 'no' }, pendingTarget: null })
    await going
    expect(rewalk).toHaveBeenCalledTimes(1)
    expect(usePortals.getState().returnOffer).toBeNull()
  })

  it('an empty PASTE keeps the destination an EDIT brought; text that is no coordinate leads nowhere', () => {
    const had = portalTo(positionHex(dest, 0), 'Deck')
    expect(pastedDestination('', had)).toBe(had)
    expect(pastedDestination('  ', had)).toBe(had)
    expect(pastedDestination('nope', had)).toBeNull()
    expect(pastedDestination(positionHex(padAt, 0), had)?.position).toEqual(padAt)
  })
})

describe('re-review of #1013: what lingers on screen moves nothing', () => {
  const onPad = (): void => { landAt(off(padAt, 0n, 1n, 0n)); checkPortals() }
  const cloudNow = (): ReturnType<typeof S>['cloud'] => S().cloud

  it('after a route that failed (waiting for X), the pad still offers ENTER and ENTER hops', async () => {
    useCyberspace.setState({ plan: { status: 'failed', message: 'no' } as never })
    expect(moveInFlight()).toBe(false)
    onPad()
    expect(usePortals.getState().offer?.key).toBe('p1')
    const going = enterPortal()
    await vi.waitFor(() => expect(posted.length).toBe(1))
    expect(posted[0].to).toEqual(dest)
    useCyberspace.setState({ position: { ...dest }, cursor: { ...dest }, proof: IDLE_PROOF, pendingTarget: null, plan: null })
    await going
    await vi.waitFor(() => expect(usePortals.getState().returnOffer).not.toBeNull())
  })

  it('after a HOSAKA error (waiting for X), the same', async () => {
    const was = cloudNow()
    useCyberspace.setState({ cloud: { ...was, status: 'error', message: 'HOSAKA said no' } })
    try {
      expect(moveInFlight()).toBe(false)
      onPad()
      expect(usePortals.getState().offer?.key).toBe('p1')
      const going = enterPortal()
      await vi.waitFor(() => expect(posted.length).toBe(1))
      useCyberspace.setState({ position: { ...dest }, cursor: { ...dest }, proof: IDLE_PROOF, pendingTarget: null })
      await going
      await vi.waitFor(() => expect(usePortals.getState().returnOffer).not.toBeNull())
    } finally {
      useCyberspace.setState({ cloud: was })
    }
  })

  it('a balance top-up being paid blocks nothing; a HOSAKA movement job does', () => {
    const was = cloudNow()
    try {
      useCyberspace.setState({ cloud: { ...was, status: 'awaiting_payment', job: null, quote: null } })
      expect(moveInFlight()).toBe(false)
      onPad()
      expect(usePortals.getState().offer?.key).toBe('p1')
      useCyberspace.setState({ cloud: { ...was, status: 'computing', job: { id: 'j' } as never } })
      expect(moveInFlight()).toBe(true)
    } finally {
      useCyberspace.setState({ cloud: was })
    }
  })

  it("a failed walk route does not keep WALK from counting as settled", () => {
    useCyberspace.setState({ plan: { status: 'failed', walk: true } as never })
    expect(walkIdle()).toBe(true)
    useCyberspace.setState({ plan: { status: 'running', walk: true } as never })
    expect(walkIdle()).toBe(false)
    useCyberspace.setState({ plan: null })
  })
})

describe('the owner\'s test of 2026-11-30', () => {
  it('RETURN PORTAL leads to the portal you came through even when the same shard was placed before with another destination', () => {
    const key = portalDraftKey({ type: 'shard', shardId: 'pad' })
    // The first portal: the same shard, to an AVATAR destination.
    seedPortalDraft(key)
    usePortalDraft.getState().set({ source: 'avatar', to: portalTo(positionHex(dest, 0)) })
    // Arrived through it; MAKE lines up the way back, and the same shard is placed again (the same key).
    usePortals.setState({ returnOffer: { to: portalTo(positionHex(padAt, 0)), boxes: [], near: dest, nearPlane: 0 } })
    makeReturnPortal()
    seedPortalDraft(key)
    expect(usePortalDraft.getState().source).toBe('return')
    expect(draftDestination()?.hex).toBe(positionHex(padAt, 0))
  })

  it('RETURN PORTAL is offered only while no portal in the h12 region round you leads back to the one you came through', () => {
    const origin = portalAt(padAt, dest, 'p1')
    const back = { to: portalTo(positionHex(padAt, 0)), boxes: origin.boxes, near: dest, nearPlane: 0 as const }
    // Nothing here leads back: offered.
    expect(returnCovered(back, [origin])).toBe(false)
    // A portal beside where you arrived, leading into the origin portal's window: covered.
    const ret = portalAt(off(dest, 2n, 0n, 0n), off(padAt, 0n, 1n, 0n), 'p2')
    expect(returnCovered(back, [origin, ret])).toBe(true)
    // One leading a few gibsons off the origin portal still counts as leading back.
    const nearBack = portalAt(off(dest, 2n, 0n, 0n), off(padAt, 10n, 0n, 0n), 'p3')
    expect(returnCovered(back, [nearBack])).toBe(true)
    // One that leads somewhere else does not.
    const elsewhere = portalAt(off(dest, 2n, 0n, 0n), off(padAt, 500n, 0n, 0n), 'p4')
    expect(returnCovered(back, [elsewhere])).toBe(false)
    // One leading back but hidden outside the h12 region round you does not.
    const far = portalAt(off(dest, 1n << 13n, 0n, 0n), padAt, 'p5')
    expect(returnCovered(back, [far])).toBe(false)
    // Found after arriving: the offer goes at the next look.
    landAt(dest)
    usePortals.setState({ returnOffer: back, portals: [origin, ret] })
    checkPortals()
    expect(usePortals.getState().returnOffer).toBeNull()
  })

  it('SELECT is first and the default for a new portal; AVATAR is the avatar', () => {
    seedPortalDraft(portalDraftKey({ type: 'shard', shardId: 'fresh' }))
    expect(usePortalDraft.getState().source).toBe('select')
    expect(draftDestination()).toBeNull()
  })

  it('SELECT: HIDE holds the portal, the cursor picks the endpoint, CONFIRM is the deploy; CANCEL goes back to aiming', () => {
    const key = portalDraftKey({ type: 'shard', shardId: 'sel' })
    seedPortalDraft(key)
    const aimed = { ...S().cursor }
    // What HIDE does with SELECT on (useShards deploy): hold, sign nothing.
    expect(selectWaits(key, pad())).toBe(true)
    beginSelect({ at: aimed, plane: 0, cursor: aimed, buildStep: null, height: 6, heightAuto: false })
    expect(selectWaits(key, pad())).toBe(false)
    // The cursor goes off to the endpoint.
    const end = off(aimed, 30n, 2n, -7n)
    useCyberspace.setState({ cursor: { ...end }, scaleExp: 0, buildStep: null })
    // CANCEL first: back where the portal was aimed, nothing chosen.
    cancelPortalSelect()
    expect(S().cursor).toEqual(aimed)
    expect(usePortalDraft.getState().selecting).toBeNull()
    expect(draftDestination()).toBeNull()
    // Again, and CONFIRM: the deploy does the rest, whichever control pressed it
    // (portalDeploy.test.ts follows it to the signed item).
    beginSelect({ at: aimed, plane: 0, cursor: aimed, buildStep: null, height: 6, heightAuto: false })
    useCyberspace.setState({ cursor: { ...end } })
    const real = useShards.getState().deploy
    const deploy = vi.fn(async () => {})
    useShards.setState({ deploy })
    try {
      confirmPortalSelect()
      expect(deploy).toHaveBeenCalledTimes(1)
      // Outside SELECT it presses nothing.
      usePortalDraft.setState({ selecting: null })
      confirmPortalSelect()
      expect(deploy).toHaveBeenCalledTimes(1)
    } finally {
      useShards.setState({ deploy: real })
    }
  })
})

describe('review of #1013, second pass', () => {
  /** A hidden portal item in the world at `at`, leading to `to`. */
  const worldPortal = (at: Position, to: Position, key: string): WorldItem => ({
    key, type: 'shard', at, plane: 0, height: 4, mine: false, shard: pad(),
    event: { id: key, pubkey: 'y', kind: 3330, created_at: 0, content: '', sig: '', tags: [['C', positionHex(at, 0)], ['portal', positionHex(to, 0)]] },
  }) as WorldItem

  it('RETURN PORTAL waits for the portals round the arrival, and is never offered where one already leads back', async () => {
    const real = useShards.getState().worldItems
    // Round the destination, a portal of someone's leading back into the pad you came through.
    const items = [worldPortal(off(dest, 3n, 0n, 0n), off(padAt, 0n, 1n, 0n), 'back')]
    useShards.setState({ worldItems: () => items })
    try {
      landAt(off(padAt, 0n, 1n, 0n))
      checkPortals()
      const going = enterPortal()
      await vi.waitFor(() => expect(posted.length).toBe(1))
      useCyberspace.setState({ position: { ...dest }, cursor: { ...dest }, proof: IDLE_PROOF, pendingTarget: null })
      await going
      // Not offered against the portals round where you left.
      expect(usePortals.getState().returnOffer).toBeNull()
      await vi.waitFor(() => expect(usePortals.getState().portals.map((p) => p.key)).toContain('back'))
      expect(usePortals.getState().returnOffer).toBeNull()
    } finally {
      useShards.setState({ worldItems: real })
    }
  })

  it('RETURN PORTAL is judged in the plane you arrived in, wherever the walker is now', () => {
    const origin = portalAt(padAt, dest, 'p1')
    const back = { to: portalTo(positionHex(padAt, 0)), boxes: origin.boxes, near: dest, nearPlane: 1 as const }
    const ret = portalAt(off(dest, 2n, 0n, 0n), off(padAt, 0n, 1n, 0n), 'p2')
    // The portal leading back is in plane 0; you arrived in plane 1: not covered.
    expect(returnCovered(back, [ret])).toBe(false)
    expect(returnCovered({ ...back, nearPlane: 0 }, [ret])).toBe(true)
  })

  it('a RETURN lined up and never placed goes when the bag MAKE opened is closed, and on reset (a new identity)', async () => {
    const stop = watchPortals()
    try {
      usePortals.setState({ returnOffer: { to: portalTo(positionHex(padAt, 0)), boxes: [], near: dest, nearPlane: 0 } })
      makeReturnPortal()
      expect(usePortalDraft.getState().prefill).not.toBeNull()
      // MAKE opens the bag on SHARDS › MINE (hud/PortalChip.tsx); shut with nothing placed, the RETURN goes.
      expect(useTerrain.getState().sheet).toBe(true)
      useTerrain.getState().setSheet(false)
      await Promise.resolve()
      expect(usePortalDraft.getState().prefill).toBeNull()
      usePortalDraft.setState({ prefill: { to: portalTo(positionHex(padAt, 0)), label: '' } })
      resetPortalWatch()
      expect(usePortalDraft.getState().prefill).toBeNull()
    } finally {
      stop()
      useBuilder.getState().exit()
    }
  })

  it('RETURN stays a choice for the whole deploy once lined up', () => {
    usePortalDraft.setState({ prefill: { to: portalTo(positionHex(padAt, 0)), label: 'Start' } })
    const key = portalDraftKey({ type: 'shard', shardId: 'r' })
    seedPortalDraft(key)
    expect(usePortalDraft.getState().returnTo?.label).toBe('Start')
    usePortalDraft.getState().set({ source: 'avatar', to: portalTo(positionHex(dest, 0)) })
    seedPortalDraft(key)
    expect(usePortalDraft.getState().returnTo).not.toBeNull()
    endPortalDraft()
    expect(usePortalDraft.getState().returnTo).toBeNull()
  })

  it('CONFIRM is off while the cursor is in the cell the portal is held in', () => {
    const at = { ...S().cursor }
    useCyberspace.setState({ scaleExp: 3, buildStep: null, buildExact: false })
    const held = { at: deployPoint(at, 3, 6), plane: 0 as const }
    expect(leadsToItself(S(), held)).toBe(true)
    useCyberspace.setState({ cursor: off(at, 8n, 0n, 0n) })
    expect(leadsToItself(S(), held)).toBe(false)
  })
})

describe('the PORTAL chip\'s words', () => {
  it('the second line leads with the hop\'s time, or ROUTE, so a phone cuts the distance and never the time', () => {
    expect(portalMeta(4660n, { oneHop: true, seconds: 0.4 })).toMatch(/^under 1 s · /)
    expect(portalMeta(4660n, { oneHop: true, seconds: 40 })).toMatch(/^40 s · /)
    expect(portalMeta(4660n, { oneHop: false, seconds: null })).toMatch(/^ROUTE · /)
    // No time known yet (no benchmark): the distance alone.
    expect(portalMeta(4660n, { oneHop: true, seconds: null })).not.toContain('·')
  })

  it('PORTAL · its name while near; the name alone once ENTER shows; PORTAL when it has none', () => {
    expect(portalTitle('Upper deck')).toBe('PORTAL · Upper deck')
    expect(portalTitle('Upper deck', true)).toBe('Upper deck')
    expect(portalTitle('')).toBe('PORTAL')
    expect(portalTitle('', true)).toBe('PORTAL')
  })
})
