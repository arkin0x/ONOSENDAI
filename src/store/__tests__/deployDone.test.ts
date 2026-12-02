/**
 * deployDone.test.ts - DONE on the deploy bar (owner, 2026-12-02: "change
 * the Cancel button to Done. When you hit Done, it should return to the
 * Place an object modal and retain your search and filtered results").
 *
 * After a placement the copy lined up again (useShards `placedLast`) has a
 * DONE where CANCEL was (hud/stash.ts donePlacing): back where the deploy
 * came from, as CANCEL before the first placement goes. PLACE OBJECT comes
 * back on its tab with its search and the folders tapped under it; the SHARD
 * FEED window comes back; a DEPLOY from the workshop goes back to the
 * workshop on the model; anything else only closes the bar. Leaving BUILD
 * mode on a copy never brings the modal back. Relays are mocked; nothing is
 * published.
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
import { placeSpawn } from '../fixtures/placeSpawn'
import { attachScrollMemory, forgetScrollMemory, recallScroll, rememberScroll, scrollKey } from '../../lib/scrollMemory'
import { heldOrder } from '../../hud/ShardFolders'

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
const up = (n = 1): void => { for (let i = 0; i < n; i++) C().moveCursor(moveDirection(C().axes(), 'up')) }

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

/** PLACE OBJECT as the owner left it: MINE, a search typed, a folder tapped shut under it. */
function pickerLeft(): void {
  P().openModels()
  P().setPickTab('mine')
  P().setPickQuery('hedge')
  P().setPickFolds({ key: 'hedge', open: { garden: false } })
}

beforeEach(async () => {
  useShards.setState({ mine: [], deleted: {}, discovered: {}, pending: null, placedLast: null, chestBack: null, workshopBack: null, deployHeight: 0, deployUnit: 0, deployTurn: [0, 0, 0], deployStatus: 'idle', deployError: null })
  B().exit()
  useStash.setState({ models: false, feed: false, chest: false, returnToModels: false, returnToFeed: false, returnToChest: false, doneTo: null, pickTab: null, pickQuery: '', pickFolds: { key: '', open: {} } })
  useWorkshop.setState({ open: false })
  C().clearFocus()
  useCyberspace.setState({ live: false, scaleExp: 6, buildStep: null })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
  await placeSpawn()
  B().enter('build')
  up(2)
})

describe('DONE after a placement from PLACE OBJECT', () => {
  it('goes back to PLACE OBJECT with the tab, the search and the folds kept, BUILD still on', async () => {
    const tee = bench()
    pickerLeft()
    P().deployModel(tee.id)
    expect(P().models).toBe(false)
    await S().deploy()
    expect(S().mine).toHaveLength(1)
    // The copy is lined up, and the modal stays down until DONE.
    expect(S().pending).toMatchObject({ shardId: tee.id })
    expect(P().models).toBe(false)
    expect(P().doneTo).toEqual({ to: 'models' })

    donePlacing()
    expect(S().pending).toBeNull()
    expect(P().models).toBe(true)
    expect(P().pickTab).toBe('mine')
    expect(P().pickQuery).toBe('hedge')
    expect(P().pickFolds).toEqual({ key: 'hedge', open: { garden: false } })
    expect(P().doneTo).toBeNull()
    expect(B().active).toBe(true)
  })

  it('after several copies, still back to PLACE OBJECT', async () => {
    const tee = bench()
    pickerLeft()
    P().deployModel(tee.id)
    await S().deploy()
    up(1)
    await S().deploy()
    up(1)
    await S().deploy()
    expect(S().placedLast?.count).toBe(3)
    donePlacing()
    expect(P().models).toBe(true)
    expect(P().pickQuery).toBe('hedge')
  })

  it('CANCEL before placing comes back with the search kept too', () => {
    const tee = bench()
    pickerLeft()
    P().deployModel(tee.id)
    S().cancelDeploy(true)
    expect(P().models).toBe(true)
    expect(P().pickQuery).toBe('hedge')
    expect(P().pickFolds.key).toBe('hedge')
  })

  it('a fresh PLACE OBJECT starts with no search', () => {
    pickerLeft()
    P().close()
    P().openModels()
    expect(P().pickQuery).toBe('')
    expect(P().pickFolds).toEqual({ key: '', open: {} })
    // The tab is still the one last used.
    expect(P().pickTab).toBe('mine')
  })

  it('leaving BUILD mode on the copy never brings the modal back', async () => {
    const tee = bench()
    pickerLeft()
    P().deployModel(tee.id)
    await S().deploy()
    B().exit()
    expect(S().pending).toBeNull()
    expect(B().active).toBe(false)
    expect(P().models).toBe(false)
    expect(P().doneTo).toBeNull()
  })

  it('something else lined up over the copy forgets where DONE went', async () => {
    const tee = bench()
    pickerLeft()
    P().deployModel(tee.id)
    await S().deploy()
    S().startDeployMessage('hello')
    expect(P().doneTo).toBeNull()
  })
})

describe('the list comes back where it was scrolled to', () => {
  it('PLACE OBJECT\'s list after DONE: once its rows have laid out, at the same place', async () => {
    forgetScrollMemory()
    const tee = bench()
    // PLACE OBJECT open on the FEED, scrolled well down, then a pick (the modal unmounts).
    const key = scrollKey('place-object-feed', C().identity.pubkey)
    pickerLeft()
    const first = new Box(9000)
    const watched = attachScrollMemory(first, key)
    first.scrollTo(2480)
    P().deployModel(tee.id)
    watched.detach()
    await S().deploy()
    donePlacing()
    expect(P().models).toBe(true)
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
})

describe('the list keeps its order on the way back', () => {
  it('MINE comes back in the order it was picked from, though the placement made its model the newest', async () => {
    const tee = bench()
    pickerLeft()
    const order = ['m1', tee.id, 'm2']
    P().deployModel(tee.id, order)
    await S().deploy()
    donePlacing()
    expect(P().pickOrder).toEqual(order)
    // A fresh PLACE OBJECT sorts afresh.
    P().close()
    P().openModels()
    expect(P().pickOrder).toBeNull()
  })

  it('heldOrder: the held order, anything new first', () => {
    const m = (id: string) => ({ id })
    const ref = (x: { id: string }) => x.id
    expect(heldOrder([m('b'), m('a'), m('new'), m('c')], ['a', 'b', 'c', 'gone'], ref).map(ref)).toEqual(['new', 'a', 'b', 'c'])
  })

  it('a fresh PLACE OBJECT after a search starts its lists at the top', () => {
    const me = C().identity.pubkey
    rememberScroll(scrollKey('place-object-mine', me), 900)
    rememberScroll(scrollKey('place-object-feed', me), 500)
    pickerLeft()
    P().close()
    P().openModels()
    expect(recallScroll(scrollKey('place-object-mine', me))).toBe(0)
    expect(recallScroll(scrollKey('place-object-feed', me))).toBe(0)
    // Without a search, the place is kept, as it always was.
    rememberScroll(scrollKey('place-object-mine', me), 700)
    P().close()
    P().openModels()
    expect(recallScroll(scrollKey('place-object-mine', me))).toBe(700)
  })
})

describe('DONE from the other ways in', () => {
  it('the SHARD FEED window: back to the window', async () => {
    const tee = bench()
    // As DEPLOY AN INSTANCE leaves it (stash useFromFeed), with a model standing in for the feed object.
    useStash.setState({ feed: false, returnToFeed: true })
    S().startDeployShard(tee.id)
    await S().deploy()
    expect(P().doneTo).toEqual({ to: 'feed' })
    donePlacing()
    expect(P().feed).toBe(true)
    expect(P().models).toBe(false)
  })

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
    expect(P().models).toBe(false)
  })

  it('a message from its composer: the bar only closes, BUILD stays on', async () => {
    S().startDeployMessage('a note')
    await S().deploy()
    expect(S().pending).toMatchObject({ type: 'message' })
    expect(P().doneTo).toBeNull()
    donePlacing()
    expect(S().pending).toBeNull()
    expect(B().active).toBe(true)
    expect(P().models || P().feed || P().message).toBe(false)
  })

  it('AGAIN on the build bar: the bar only closes', async () => {
    const tee = bench()
    pickerLeft()
    P().deployModel(tee.id)
    await S().deploy()
    donePlacing()
    P().close()
    expect(S().placeAgain()).toBe(true)
    donePlacing()
    expect(S().pending).toBeNull()
    expect(P().models).toBe(false)
  })
})
