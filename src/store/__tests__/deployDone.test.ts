/**
 * deployDone.test.ts - DONE on the deploy bar (owner, 2026-12-02: "change
 * the Cancel button to Done. When you hit Done, it should return to the
 * Place an object modal and retain your search and filtered results"; that
 * list is the BAG now, unified BAG plan PR 5 and PR 6).
 *
 * After a placement the copy lined up again (useShards `placedLast`) has a
 * DONE where CANCEL was (hud/stash.ts donePlacing): back where the deploy
 * came from, as CANCEL before the first placement goes. The bag comes back on
 * its tab with its search, folder, chip and scroll (SHARDS' MINE or FEED);
 * something made in MAKE comes back to MAKE; a DEPLOY from the workshop goes
 * back to the workshop on the model; anything else only closes the bar.
 * Leaving BUILD mode on a copy never brings the bag back. Relays are mocked;
 * nothing is published.
 */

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

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { newShard, type ShardModel } from 'sno-core/shards'
import { moveDirection } from '../../lib/moves'
import { donePlacing, useStash } from '../../hud/stash'
import { useBuilder } from '../useBuilder'
import { useCyberspace } from '../useCyberspace'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useTerrain } from '../useTerrain'
import { placeSpawn } from '../fixtures/placeSpawn'
import { attachScrollMemory, forgetScrollMemory, scrollKey } from '../../lib/scrollMemory'
import { heldOrder } from '../../hud/ShardFolders'
import { bagClosed, useBagOpen } from '../../terrain/bagOpen'
import { placeFromBag } from '../../terrain/bagPlace'
import { startHeld } from '../hotbarPlace'
// The bag's way back is lent by terrain/openBag.ts as it loads, and MAKE's by hud/BagMake.tsx.
import '../../terrain/openBag'
import '../../hud/BagMake'

/** A scrolling list as a browser has it: scrollTop clamps to what the rows laid out so far reach. */
class Box {
  private top = 0
  clientHeight = 600
  constructor(public scrollHeight: number) {}
  get scrollTop(): number { return this.top }
  set scrollTop(v: number) { this.top = Math.max(0, Math.min(v, this.scrollHeight - this.clientHeight)) }
  private on = new Map<string, Set<() => void>>()
  addEventListener(type: string, fn: () => void): void { if (!this.on.has(type)) this.on.set(type, new Set()); this.on.get(type)!.add(fn) }
  removeEventListener(type: string, fn: () => void): void { this.on.get(type)?.delete(fn) }
  scrollTo(top: number): void { this.scrollTop = top; for (const fn of this.on.get('scroll') ?? []) fn() }
}

const S = () => useShards.getState()
const B = () => useBuilder.getState()
const C = () => useCyberspace.getState()
const P = () => useStash.getState()
const G = () => useBagOpen.getState()
const sheet = (): boolean => useTerrain.getState().sheet
const up = (n = 1): void => { for (let i = 0; i < n; i++) C().moveCursor(moveDirection(C().axes(), 'up')) }
/** The bag comes back a task later (terrain/openBag.ts reopenBag). */
const later = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

function model(name: string): ShardModel {
  return {
    ...newShard(name),
    unit: 6,
    vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [2, 0, 0], c: [0, 1, 0] }, { p: [0, 1, 0], c: [0, 0, 1] }],
    faces: [[0, 1, 2]],
  }
}

function bench(): ShardModel {
  const tee = model('basilica-hedge-tee')
  useWorkshop.setState({ shards: [tee, model('pebble')], currentId: tee.id })
  return tee
}

/** The bag as the owner left it: SHARDS › MINE, a search typed, a folder chosen, the list scrolled. */
function bagLeft(): void {
  useBagOpen.setState({ tab: 'shards', source: 'mine', query: 'hedge', folder: 'garden', scroll: 340 })
  useTerrain.setState({ sheet: true })
}

/** PLACE on a shard in the bag, as the line over the tiles does it. */
function placeShard(tee: ShardModel): string | null {
  return placeFromBag('shards', () => startHeld({ kind: 'shard', id: tee.id, name: tee.name }))
}

beforeEach(async () => {
  useShards.setState({ mine: [], deleted: {}, discovered: {}, pending: null, placedLast: null, chestBack: null, workshopBack: null, deployHeight: 0, deployUnit: 0, deployTurn: [0, 0, 0], deployStatus: 'idle', deployError: null, deployInto: null })
  B().exit()
  useStash.setState({ chest: false, message: false, returnToChest: false, doneTo: null })
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ returnTo: null })
  useWorkshop.setState({ open: false })
  C().clearFocus()
  useCyberspace.setState({ live: false, scaleExp: 6, buildStep: null })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
  await placeSpawn()
  B().enter('build')
  up(2)
})

describe('DONE after a placement from the bag', () => {
  it('goes back to the bag on SHARDS with the search, the folder and the scroll kept, BUILD still on', async () => {
    const tee = bench()
    bagLeft()
    expect(placeShard(tee)).toBeNull()
    // The bag goes for the cards.
    expect(sheet()).toBe(false)
    await S().deploy()
    expect(S().mine).toHaveLength(1)
    // The copy is lined up, and the bag stays down until DONE.
    expect(S().pending).toMatchObject({ shardId: tee.id })
    expect(sheet()).toBe(false)
    expect(P().doneTo).toMatchObject({ to: 'bag', view: { tab: 'shards', source: 'mine', query: 'hedge', folder: 'garden', scroll: 340 } })

    donePlacing()
    expect(S().pending).toBeNull()
    await later()
    expect(sheet()).toBe(true)
    expect(G()).toMatchObject({ tab: 'shards', source: 'mine', query: 'hedge', folder: 'garden', scroll: 340 })
    expect(P().doneTo).toBeNull()
    expect(B().active).toBe(true)
  })

  it('after several copies, still back to the bag', async () => {
    const tee = bench()
    bagLeft()
    placeShard(tee)
    await S().deploy()
    up(1)
    await S().deploy()
    up(1)
    await S().deploy()
    expect(S().placedLast?.count).toBe(3)
    donePlacing()
    await later()
    expect(sheet()).toBe(true)
    expect(G().query).toBe('hedge')
  })

  it('CANCEL before placing comes back with the search kept too', async () => {
    const tee = bench()
    bagLeft()
    placeShard(tee)
    S().cancelDeploy(true)
    await later()
    expect(sheet()).toBe(true)
    expect(G()).toMatchObject({ tab: 'shards', query: 'hedge', folder: 'garden' })
  })

  it('from SHARDS › FEED: back on FEED', async () => {
    const tee = bench()
    useBagOpen.setState({ tab: 'shards', source: 'feed', query: 'tee' })
    useTerrain.setState({ sheet: true })
    // A model standing in for the feed object: the way back is the bag's, whatever is lined up.
    placeShard(tee)
    await S().deploy()
    expect(P().doneTo).toMatchObject({ to: 'bag', view: { tab: 'shards', source: 'feed', query: 'tee' } })
    donePlacing()
    await later()
    expect(G()).toMatchObject({ tab: 'shards', source: 'feed', query: 'tee' })
  })

  it('leaving BUILD mode on the copy never brings the bag back', async () => {
    const tee = bench()
    bagLeft()
    placeShard(tee)
    await S().deploy()
    B().exit()
    await later()
    expect(S().pending).toBeNull()
    expect(B().active).toBe(false)
    expect(sheet()).toBe(false)
    expect(P().doneTo).toBeNull()
  })

  it('something else lined up over the copy forgets where DONE went', async () => {
    const tee = bench()
    bagLeft()
    placeShard(tee)
    await S().deploy()
    S().startDeployMessage('hello')
    expect(P().doneTo).toBeNull()
  })
})

describe('DONE and CANCEL after something made in MAKE', () => {
  /** The bag open on MAKE, as BUILD opens it. */
  const onMake = (): void => { useBagOpen.setState({ tab: 'make' }); useTerrain.setState({ sheet: true }) }

  it('a message from its composer: the bag goes for the cards, and DONE brings MAKE back', async () => {
    onMake()
    // The composer's PLACE MESSAGE, over the bag.
    S().startDeployMessage('a note')
    expect(sheet()).toBe(false)
    expect(G().returnTo).toMatchObject({ tab: 'make' })
    await S().deploy()
    expect(S().pending).toMatchObject({ type: 'message' })
    expect(P().doneTo).toMatchObject({ to: 'bag', view: { tab: 'make' } })
    donePlacing()
    await later()
    expect(S().pending).toBeNull()
    expect(sheet()).toBe(true)
    expect(G().tab).toBe('make')
    expect(B().active).toBe(true)
  })

  it('CANCEL on what a composer lined up: MAKE again', async () => {
    onMake()
    S().startDeployMessage('a note')
    S().cancelDeploy(true)
    await later()
    expect(sheet()).toBe(true)
    expect(G().tab).toBe('make')
  })

  it('an item, which lines up no copy: hidden, the bag stays shut', async () => {
    onMake()
    S().startDeployMessage('a note')
    // As a key placed: no copy after it (useShards repeatable). Stood in for by ending the deploy as placed.
    useShards.setState({ pending: null, deployStatus: 'done' })
    await later()
    expect(sheet()).toBe(false)
    expect(G().returnTo).toBeNull()
  })

  it('AGAIN from MAKE: DONE comes back to MAKE', async () => {
    const tee = bench()
    bagLeft()
    placeShard(tee)
    await S().deploy()
    donePlacing()
    await later()
    useBagOpen.setState({ tab: 'make' })
    expect(placeFromBag('make', () => (S().placeAgain() ? null : 'nothing'))).toBeNull()
    expect(sheet()).toBe(false)
    await S().deploy()
    donePlacing()
    await later()
    expect(sheet()).toBe(true)
    expect(G().tab).toBe('make')
  })
})

describe('the feed comes back where it was scrolled to', () => {
  it("SHARDS › FEED's list after DONE: once its rows have laid out, at the same place", async () => {
    forgetScrollMemory()
    const tee = bench()
    // The feed in the bag (hud/StashModals.tsx BagFeed names its list shard-feed), scrolled well down, then a PLACE A COPY.
    const key = scrollKey('shard-feed', C().identity.pubkey)
    useBagOpen.setState({ tab: 'shards', source: 'feed' })
    useTerrain.setState({ sheet: true })
    const first = new Box(9000)
    const watched = attachScrollMemory(first, key)
    first.scrollTo(2480)
    placeShard(tee)
    watched.detach()
    await S().deploy()
    donePlacing()
    await later()
    expect(sheet()).toBe(true)
    // Drawn again: the rows are still being laid out (pictures, a page still being read), so it waits rather than stop part way.
    let ready = false
    const again = new Box(1200)
    const back = attachScrollMemory(again, key, () => ready)
    expect(again.scrollTop).toBe(0)
    again.scrollHeight = 9000
    ready = true
    back.settle()
    expect(again.scrollTop).toBe(2480)
    back.detach()
  })

  it('heldOrder: the held order, anything new first', () => {
    const m = (id: string) => ({ id })
    const ref = (x: { id: string }) => x.id
    expect(heldOrder([m('b'), m('a'), m('new'), m('c')], ['a', 'b', 'c', 'gone'], ref).map(ref)).toEqual(['new', 'a', 'b', 'c'])
  })
})

describe('DONE from the other ways in', () => {
  it('DEPLOY from the workshop: back to the workshop on the model', async () => {
    const tee = bench()
    S().startDeployShard(tee.id, 'workshop')
    await S().deploy()
    expect(P().doneTo).toEqual({ to: 'workshop', shardId: tee.id })
    // Nothing ever sees the deploy over with the workshop still shut (the tutorial's workshop step reads that, review of this PR).
    const seen: boolean[] = []
    const off = useShards.subscribe((s, prev) => { if (s.pending === null && prev.pending !== null) seen.push(useWorkshop.getState().open) })
    donePlacing()
    off()
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(Boolean)).toBe(true)
    expect(S().pending).toBeNull()
    expect(useWorkshop.getState().open).toBe(true)
    expect(useWorkshop.getState().currentId).toBe(tee.id)
    expect(sheet()).toBe(false)
  })

  it('a message lined up outside the bag: the bar only closes, BUILD stays on', async () => {
    S().startDeployMessage('a note')
    await S().deploy()
    expect(S().pending).toMatchObject({ type: 'message' })
    expect(P().doneTo).toBeNull()
    donePlacing()
    await later()
    expect(S().pending).toBeNull()
    expect(B().active).toBe(true)
    expect(sheet() || P().message).toBe(false)
  })
})
