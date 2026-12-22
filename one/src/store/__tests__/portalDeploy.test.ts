/**
 * portalDeploy.test.ts - a portal placed for real (store/portalDraft.ts,
 * useShards deploy; DECK-0003 §1.20, §3.6), from HIDE to the signed item:
 *
 * - HIDE on SELECT holds the portal and signs nothing; CONFIRM writes the
 *   `portal` tag on the inline kind 3330 item, sealed in its bag;
 * - Space and the pad's PLACE call the deploy itself, so during SELECT they
 *   confirm as CONFIRM does, and never hide the portal with no destination;
 * - a zoom while the endpoint is picked does not move where the portal lands;
 * - the endpoint picked in a region with a bag of yours never brings that
 *   bag's riddle and switches into the portal's bag;
 * - the copy lined up after a portal placed on SELECT picks its own endpoint
 *   and starts with no name;
 * - a copy on the very spot of the last one waits for a move before SELECT;
 * - PASTE text that is not a coordinate hides nothing;
 * - a portal too big to go inline anywhere is refused before any key work,
 *   measured as the deploy sends it;
 * - a move of a build that no longer holds a portal drops the tag it carried.
 */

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

const sent: { kind: number; tags: string[][]; id: string }[] = []
const HIDDEN = 33330
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async (_relays: string[], ev: { kind: number; tags: string[][]; id: string }) => {
    sent.push(ev)
    return { ok: true }
  }),
  query: vi.fn(async () => []),
  queryEach: vi.fn(async (f: { kinds: number[]; '#d': string[] }) => [{ url: 'wss://relay.test', outcome: 'answered', events: f.kinds.includes(HIDDEN) ? [] : sent.filter((e) => f.kinds.includes(e.kind) && e.tags.some((t) => t[0] === 'd' && f['#d'].includes(t[1]))) }]),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { PORTAL_TOO_BIG, atLastSpot, ownBagIn, regionOf, sentModel, useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useBuilder } from '../useBuilder'
import { portalDraftKey, seedPortalDraft, usePortalDraft } from '../portalDraft'
import { confirmPortalSelect, watchPortals } from '../usePortals'
import { bagEntries, HIDDEN_KIND, OBJECT_KIND, SHARD_KIND } from '../../lib/hidden'
import { hexToBytes, positionHex, type NostrEvent } from '../../lib/events'
import { portalTo, readPortalTag, withPortalFlag } from '../../lib/portal'
import { deployPoint, MAX_SCALE_EXP, type Position } from '../../lib/space'
import { buildStepOf } from '../../lib/buildCursor'

const S = () => useCyberspace.getState()
const D = () => useShards.getState()

/** Bits set all the way down, so no cell's centre is the cursor by accident. */
const SPOT: Position = { x: (1n << 70n) + 0x1d3c5a7f9n, y: (1n << 60n) + 0x2b4c3n, z: (1n << 72n) + 0x7e5a1n }

function portalShard(vertexCount = 3, portal = true): ShardModel {
  const base: ShardModel = {
    ...newShard('Door'),
    unit: 0,
    vertices: Array.from({ length: vertexCount }, (_, i) => ({ p: [i % 16, Math.floor(i / 16) % 16, Math.floor(i / 256)] as [number, number, number], c: [1, 1, 1] as [number, number, number] })),
    faces: [[0, 1, 2]],
  }
  const shard = withPortalFlag(base, portal)
  useWorkshop.setState({ shards: [shard], currentId: shard.id })
  return shard
}

/** Line a portal up as the deploy bar does: the deploy, and the PORTAL row's draft for it. */
function lineUp(shard: ShardModel, height = 4): void {
  D().startDeployShard(shard.id)
  useShards.setState({ deployHeight: height, deployHeightAuto: false })
  seedPortalDraft(portalDraftKey(D().pending))
}

/** Every signature asked for, counted. */
let signs = 0
let realSign: ReturnType<typeof S>['signEvent']

const lastBag = (): NostrEvent => [...sent].reverse().find((e) => e.kind === HIDDEN_KIND) as unknown as NostrEvent

beforeEach(() => {
  sent.length = 0
  signs = 0
  useShards.setState({ mine: [], deleted: {}, discovered: {}, pending: null, deployHeight: 0, deployUnit: 0, deployStatus: 'idle', deployError: null, placedLast: null })
  usePortalDraft.setState({ key: null, to: null, source: 'select', label: '', prefill: null, selecting: null, spot: null, returnTo: null, pasteBad: false })
  useBuilder.getState().exit()
  S().clearFocus()
  useCyberspace.setState({ live: true, position: SPOT, anchor: SPOT, cursor: SPOT, scaleExp: 3, buildStep: null, buildSettle: null, buildExact: false, spectate: null, exploreIndex: null, transit: null, plane: 0, anchorPlane: 0, headPlane: 0 })
  realSign = S().signEvent
  useCyberspace.setState({ signEvent: (t, p) => { signs++; return realSign(t, p) } })
})

afterEach(() => {
  useCyberspace.setState({ signEvent: realSign })
  useShards.setState({ pending: null, deployStatus: 'idle' })
  useBuilder.getState().exit()
})

describe('HIDE, SELECT, CONFIRM: the portal tag on the signed item', () => {
  it('HIDE holds and signs nothing; CONFIRM hides it inline with its tag, sealed in the bag', async () => {
    lineUp(portalShard())
    const held = deployPoint(S().cursor, buildStepOf(S()), 4)
    await D().deploy()
    expect(usePortalDraft.getState().selecting?.at).toEqual(held)
    expect(signs).toBe(0)
    expect(sent).toEqual([])
    expect(D().mine).toEqual([])
    // The cursor goes off to the endpoint.
    const end = { x: SPOT.x + 4000n, y: SPOT.y, z: SPOT.z - 900n }
    useCyberspace.setState({ cursor: end })
    expect(signs).toBe(0)
    confirmPortalSelect()
    await vi.waitFor(() => expect(D().deployStatus).toBe('done'))
    const row = D().mine[0]
    expect(row.inner.kind).toBe(SHARD_KIND)
    expect(row.ref).toBeUndefined()
    expect(readPortalTag(row.inner.tags)?.hex).toBe(positionHex(deployPoint(end, 3, MAX_SCALE_EXP), 0))
    // Where HIDE held it, and the cursor back there.
    expect(row.inner.tags.find((t) => t[0] === 'C')?.[1]).toBe(positionHex(held, 0))
    expect(S().cursor).toEqual(SPOT)
    // Sealed in the bag as itself: inline, no public object.
    expect(sent.some((e) => e.kind === OBJECT_KIND)).toBe(false)
    const entries = await bagEntries(lastBag(), hexToBytes(row.keyHex))
    const inner = entries.find((e) => !Array.isArray(e) && (e as NostrEvent).id === row.inner.id) as NostrEvent | undefined
    expect(readPortalTag(inner?.tags)?.hex).toBe(positionHex(deployPoint(end, 3, MAX_SCALE_EXP), 0))
  })

  it('Space and the pad\'s PLACE (both the deploy itself) during SELECT confirm; on the portal itself they wait', async () => {
    lineUp(portalShard())
    await D().deploy()
    expect(usePortalDraft.getState().selecting).not.toBeNull()
    // Still on the portal: a portal never leads to itself, so the press does nothing.
    await D().deploy()
    expect(usePortalDraft.getState().selecting).not.toBeNull()
    expect(signs).toBe(0)
    expect(D().mine).toEqual([])
    const end = { x: SPOT.x - 300n, y: SPOT.y + 12n, z: SPOT.z }
    useCyberspace.setState({ cursor: end })
    await D().deploy()
    expect(D().deployStatus).toBe('done')
    expect(usePortalDraft.getState().selecting).toBeNull()
    expect(readPortalTag(D().mine[0].inner.tags)?.hex).toBe(positionHex(deployPoint(end, 3, MAX_SCALE_EXP), 0))
  })

  it('a zoom while the endpoint is picked does not move where the portal lands', async () => {
    useBuilder.getState().enter('build')
    lineUp(portalShard())
    const held = deployPoint(S().cursor, buildStepOf(S()), 4)
    expect(held).not.toEqual(SPOT)
    await D().deploy()
    const end = { x: SPOT.x + 70n, y: SPOT.y, z: SPOT.z + 5n }
    useCyberspace.setState({ cursor: end })
    // Zoom out and back in: the build view holds the cursor exactly from here on (useBuilder buildExact).
    S().adjustScale(1)
    S().adjustScale(-1)
    expect(S().buildExact).toBe(true)
    await D().deploy()
    expect(D().deployStatus).toBe('done')
    expect(D().mine[0].inner.tags.find((t) => t[0] === 'C')?.[1]).toBe(positionHex(held, 0))
  })

  it('the copy lined up after it picks its own endpoint, with no name', async () => {
    const stop = watchPortals()
    try {
      lineUp(portalShard())
      await D().deploy()
      usePortalDraft.getState().set({ label: 'Deck' })
      useCyberspace.setState({ cursor: { x: SPOT.x + 500n, y: SPOT.y, z: SPOT.z } })
      await D().deploy()
      expect(D().deployStatus).toBe('done')
      expect(readPortalTag(D().mine[0].inner.tags)?.label).toBe('Deck')
      // The copy: SELECT again, nothing chosen, no name.
      const d = usePortalDraft.getState()
      expect(d.to).toBeNull()
      expect(d.label).toBe('')
      useCyberspace.setState({ cursor: { x: SPOT.x + 4096n, y: SPOT.y, z: SPOT.z } })
      const before = signs
      await D().deploy()
      expect(usePortalDraft.getState().selecting).not.toBeNull()
      expect(signs).toBe(before)
    } finally {
      stop()
    }
  })
})

describe('the copy, and PASTE', () => {
  it('a copy on the very spot of the last one: PLACED HERE before SELECT, not a silent CONFIRM after it', async () => {
    const stop = watchPortals()
    try {
      lineUp(portalShard())
      await D().deploy()
      useCyberspace.setState({ cursor: { x: SPOT.x + 500n, y: SPOT.y, z: SPOT.z } })
      await D().deploy()
      expect(D().deployStatus).toBe('done')
      // The cursor is back where the portal was placed, and the copy is lined up there.
      expect(S().cursor).toEqual(SPOT)
      expect(atLastSpot(D(), S())).toBe(true)
      const before = signs
      await D().deploy()
      expect(usePortalDraft.getState().selecting).toBeNull()
      expect(signs).toBe(before)
      // A move, and SELECT starts.
      useCyberspace.setState({ cursor: { x: SPOT.x + 4096n, y: SPOT.y, z: SPOT.z } })
      await D().deploy()
      expect(usePortalDraft.getState().selecting).not.toBeNull()
    } finally {
      stop()
    }
  })

  it('PASTE holding text that is not a coordinate: Space or the pad hides nothing', async () => {
    lineUp(portalShard())
    usePortalDraft.getState().set({ source: 'paste', to: null })
    usePortalDraft.setState({ pasteBad: true })
    await D().deploy()
    expect(D().deployStatus).toBe('idle')
    expect(signs).toBe(0)
    expect(sent).toEqual([])
    // Fixed: it goes.
    usePortalDraft.setState({ pasteBad: false, to: portalTo(positionHex({ x: 1n, y: 2n, z: 3n }, 0)) })
    await D().deploy()
    expect(D().deployStatus).toBe('done')
  })
})

describe('what SELECT and the size check measure', () => {
  it('a feed copy as the deploy sends it: only what you signed; a LIVE LINK and an EDIT as they are', () => {
    const theirs = { ...newShard('Gate'), author: 'f'.repeat(64), objects: { ['a'.repeat(64)]: {} } } as unknown as ShardModel
    const feed = { type: 'shard', shardId: 'feed', object: { address: `33331:${'f'.repeat(64)}:d`, shard: theirs, pubkey: 'f'.repeat(64) } } as never
    const copy = sentModel(theirs, feed, false, 'e'.repeat(64))
    expect(copy).not.toBe(theirs)
    expect(copy && 'objects' in copy).toBe(false)
    expect(sentModel(theirs, feed, true, 'e'.repeat(64))).toBe(theirs)
    expect(sentModel(theirs, { type: 'shard', shardId: 'x', edit: { eventId: '1' } } as never, false, 'e'.repeat(64))).toBe(theirs)
    expect(sentModel(theirs, { type: 'shard', shardId: 'x' } as never, false, 'e'.repeat(64))).toBe(theirs)
  })
})

describe('SELECT across a room of yours', () => {
  it('the room the cursor crosses changes neither the height nor the pose and hint the portal goes with', async () => {
    lineUp(portalShard())
    await D().deploy()
    expect(usePortalDraft.getState().selecting).not.toBeNull()
    // As if HIDE was pressed in a room of yours: the snap the room left.
    const snap = { room: 'held-room', chosen: 6, kept: { up: true, follow: false, hint: null } }
    useShards.setState({ deployRoomSnap: snap })
    // Picking the endpoint: the cursor moves, and the store hears it (the cursor subscription calls syncRoomSnap).
    useCyberspace.setState({ cursor: { x: SPOT.x + 9000n, y: SPOT.y, z: SPOT.z } })
    D().syncRoomSnap()
    expect(D().deployRoomSnap).toBe(snap)
    expect(D().deployHeight).toBe(4)
  })
})

describe('SELECT across a region with a bag of yours', () => {
  /** What the deploy bar does as the cursor moves: seed the controls from your bag in the cursor's region (DeployBar). */
  const barFollows = (): void => {
    const cs = S()
    const h = D().deployHeight
    D().seedDeployBag(ownBagIn(D().mine, regionOf(deployPoint(cs.cursor, buildStepOf(cs), h), cs.plane, h)))
  }

  it('the portal goes into its own bag with the riddle and switches set before HIDE', async () => {
    const OTHER: Position = { x: SPOT.x + (1n << 24n), y: SPOT.y, z: SPOT.z }
    // A bag of yours over there, with a riddle, no H and its contents said.
    useCyberspace.setState({ cursor: OTHER })
    D().startDeployMessage('elsewhere')
    D().setDeployHeight(4)
    barFollows()
    D().setDeployBag({ riddle: 'theirs', heightTag: false, contents: true })
    await D().deploy()
    expect(D().deployStatus).toBe('done')
    expect(lastBag().content).toBe('theirs')
    useShards.setState({ pending: null, deployStatus: 'idle', placedLast: null })
    // The portal, here, its bag's controls set before HIDE.
    useCyberspace.setState({ cursor: SPOT })
    lineUp(portalShard())
    barFollows()
    D().setDeployBag({ riddle: 'ours', heightTag: true, contents: false })
    await D().deploy()
    expect(usePortalDraft.getState().selecting).not.toBeNull()
    // The endpoint is picked inside that other bag's region, and the bar follows the cursor there.
    useCyberspace.setState({ cursor: OTHER })
    barFollows()
    expect(D().deployBag).toMatchObject({ riddle: 'ours', heightTag: true, contents: false })
    await D().deploy()
    expect(D().deployStatus).toBe('done')
    expect(readPortalTag(D().mine.find((d) => d.inner.kind === SHARD_KIND)?.inner.tags)?.hex).toBe(positionHex(deployPoint(OTHER, 3, MAX_SCALE_EXP), 0))
    const bag = lastBag()
    expect(bag.content).toBe('ours')
    expect(bag.tags.some((t) => t[0] === 'H')).toBe(true)
    expect(bag.tags.some((t) => t[0] === 'contents')).toBe(false)
  })
})

describe('what a portal may not be', () => {
  it('too big to go inline anywhere: refused before any key is worked out, and before SELECT', async () => {
    const statuses: string[] = []
    const un = useShards.subscribe((n) => { statuses.push(n.deployStatus) })
    try {
      lineUp(portalShard(3000))
      await D().deploy()
      expect(D().deployError).toBe(PORTAL_TOO_BIG)
      expect(usePortalDraft.getState().selecting).toBeNull()
      // With a destination already chosen (no SELECT), the same, before the key.
      usePortalDraft.getState().set({ source: 'paste', to: portalTo(positionHex({ x: 1n, y: 2n, z: 3n }, 0)) })
      await D().deploy()
      expect(D().deployError).toBe(PORTAL_TOO_BIG)
      expect(statuses).not.toContain('working')
      expect(signs).toBe(0)
      expect(sent).toEqual([])
    } finally {
      un()
    }
  })

  it('a LIVE LINK with junk left in PASTE still goes: it has no PORTAL card to fix it', async () => {
    const shard = portalShard()
    lineUp(shard)
    useShards.setState({ pending: { type: 'shard', shardId: 'feed', object: { address: `33331:${'f'.repeat(64)}:d`, shard, pubkey: 'f'.repeat(64) } as never }, deployLink: false })
    seedPortalDraft(portalDraftKey(D().pending))
    usePortalDraft.getState().set({ source: 'paste', to: null })
    usePortalDraft.setState({ pasteBad: true })
    // As a copy, the junk holds it.
    await D().deploy()
    expect(D().deployStatus).toBe('idle')
    expect(signs).toBe(0)
    // LIVE LINK on: the author's object by reference, no tag of yours, and it goes.
    useShards.setState({ deployLink: true })
    await D().deploy()
    // Past the PASTE refusal and on into the deploy (this stand-in feed object has no event to link, so it ends there).
    expect(D().deployStatus).not.toBe('idle')
    expect(usePortalDraft.getState().selecting).toBeNull()
  })

  it('a LIVE LINK never starts SELECT and writes no tag', async () => {
    const shard = portalShard()
    lineUp(shard)
    useShards.setState({ pending: { type: 'shard', shardId: 'feed', object: { address: `33331:${'f'.repeat(64)}:d`, shard, pubkey: 'f'.repeat(64) } as never }, deployLink: true })
    seedPortalDraft(portalDraftKey(D().pending))
    await D().deploy()
    expect(usePortalDraft.getState().selecting).toBeNull()
  })

  it('a move of a build that no longer holds a portal drops the tag it carried', async () => {
    // LOCAL: the move is checked against no relay copy.
    useCyberspace.setState({ live: false })
    lineUp(portalShard())
    usePortalDraft.getState().set({ source: 'paste', to: portalTo(positionHex({ x: 1n, y: 2n, z: 3n }, 0)) })
    await D().deploy()
    const row = D().mine[0]
    expect(readPortalTag(row.inner.tags)).not.toBeNull()
    // Its build changed since: no portal in it any more.
    useShards.setState({ mine: [{ ...row, shard: withPortalFlag(row.shard!, false) }], pending: null })
    usePortalDraft.setState({ key: null })
    D().startEditShard(row.eventId)
    useCyberspace.setState({ cursor: { x: SPOT.x + 40n, y: SPOT.y, z: SPOT.z } })
    await D().deploy()
    expect(D().deployError).toBeNull()
    expect(D().deployStatus).toBe('done')
    expect(readPortalTag(D().mine[0].inner.tags)).toBeNull()
  })
})
