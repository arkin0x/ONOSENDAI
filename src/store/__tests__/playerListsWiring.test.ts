/**
 * playerListsWiring.test.ts - the player record's starred places with the real list (store/useStarred.ts on
 * store/personalLists.ts, in a fake IndexedDB): before the list is read for you, nothing in it is taken for a removal
 * and nothing from the relay is laid in; once read, a place from another device shows, and one taken off here goes
 * out as taken off.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}
;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()

import type { SelfRecord } from '../../lib/selfRecord'
import { placeKey, type StarredPlace } from '../../lib/starred'
import { placesPart, targetsPart } from '../playerLists'
import { personalListsMade } from '../personalLists'
import { useCyberspace } from '../useCyberspace'
import { forgetHeldLedgers, noteRemoved, readLedgerRaw, writeLedger } from '../listLedger'
import { MAX_STARRED } from '../../lib/starred'
import { starredList, useStarred } from '../useStarred'

const ME = 'c'.repeat(64)
const place = (x: number, at: number): StarredPlace => ({ input: `${x}, 2, 3`, label: `${x}, 2, 3`, plane: 0, at })
type Entry = { m?: { at: number; v: StarredPlace }; x?: number }

describe('starred places in the player record, with the real list', () => {
  it('a list not read yet is left alone; once read, places come in and a removal goes out', async () => {
    // Not read for ME yet: nothing to send, and the relay's copy waits.
    const before: SelfRecord = {}
    placesPart.local(ME, before)
    expect(before.sp).toBeUndefined()
    const remote = { sp: { [placeKey(place(9, 900))]: { m: { at: 900, v: place(9, 900) } } } }
    placesPart.adopt(ME, remote)
    expect(useStarred.getState().places).toEqual([])

    await starredList.setOwner(ME)
    expect(starredList.ready()).toBe(ME)
    useStarred.getState().add({ position: { x: 1n, y: 2n, z: 3n }, plane: 0, label: '1, 2, 3', input: '1, 2, 3' })
    placesPart.adopt(ME, remote)
    expect(useStarred.getState().places.map((p) => p.input).sort()).toEqual(['1, 2, 3', '9, 2, 3'])

    useStarred.getState().remove({ input: '9, 2, 3', plane: 0 })
    const after: SelfRecord = {}
    placesPart.local(ME, after)
    const sp = after.sp as Record<string, Entry>
    expect(sp[placeKey(place(9, 0))].x).toBeGreaterThanOrEqual(900)
    expect(sp[placeKey(place(9, 0))].m).toBeUndefined()
    expect(sp[placeKey(place(1, 0))].m?.v.input).toBe('1, 2, 3')
    await starredList.flush()
  })

  it('a full list: the oldest taken off and a new star at once, before any sync, stays off on the relay', async () => {
    const ME2 = 'e'.repeat(64)
    await starredList.setOwner(ME2)
    const spot = (x: number) => ({ position: { x: BigInt(x), y: 2n, z: 3n }, plane: 0 as const, label: `${x}, 2, 3`, input: `${x}, 2, 3` })
    for (let i = 1; i <= MAX_STARRED; i++) useStarred.getState().add(spot(i))
    const first: SelfRecord = {}
    placesPart.local(ME2, first)
    expect(Object.keys(first.sp as object)).toHaveLength(MAX_STARRED)
    // The oldest (1) taken off, and 1000 starred, with no record made between.
    useStarred.getState().remove({ input: '1, 2, 3', plane: 0 })
    useStarred.getState().add(spot(1000))
    // And a star on the full list, which pushes 2 off this list without taking it off.
    useStarred.getState().add(spot(1001))
    const after: SelfRecord = {}
    placesPart.local(ME2, after)
    const sp = after.sp as Record<string, Entry>
    expect(sp['0:1, 2, 3'].m).toBeUndefined()
    expect(sp['0:1, 2, 3'].x).toBeDefined()
    expect(sp['0:2, 2, 3'].m).toBeDefined()
    expect(sp['0:2, 2, 3'].x).toBeUndefined()
    expect(sp['0:1000, 2, 3'].m).toBeDefined()
    await starredList.flush()
  })

  it('TARGET: nothing sent and nothing taken in before the list is read for you', () => {
    const r: SelfRecord = {}
    targetsPart.local(ME, r)
    expect(r.tg).toBeUndefined()
    targetsPart.adopt(ME, { tg: { ['f'.repeat(64)]: { m: { at: 5, v: { pubkey: 'f'.repeat(64), name: null } } } } })
    targetsPart.local(ME, r)
    expect(r.tg).toBeUndefined()
  })

  it('UNDO through SAVED: the place is back for good, over its removal, on the relay too', async () => {
    const ME3 = '3'.repeat(64)
    await starredList.setOwner(ME3)
    useStarred.getState().add({ position: { x: 5n, y: 2n, z: 3n }, plane: 0, label: '5, 2, 3', input: '5, 2, 3' })
    const before: SelfRecord = {}
    placesPart.local(ME3, before)
    useStarred.getState().removeUndoable({ input: '5, 2, 3', plane: 0 })
    const gone: SelfRecord = {}
    placesPart.local(ME3, gone)
    expect((gone.sp as Record<string, Entry>)['0:5, 2, 3'].m).toBeUndefined()
    expect(useStarred.getState().undoRemove()).toBe(true)
    const back: SelfRecord = {}
    placesPart.local(ME3, back)
    expect((back.sp as Record<string, Entry>)['0:5, 2, 3'].m).toBeDefined()
    // The removal as another device still has it does not take it off again.
    placesPart.adopt(ME3, gone)
    expect(useStarred.getState().places.map((p) => p.input)).toContain('5, 2, 3')
    await starredList.flush()
  })

  it('TARGET through the store: added, taken off and added again, each kept as it is made', async () => {
    const ME4 = '4'.repeat(64)
    const T = '9'.repeat(64)
    for (const l of personalListsMade()) await l.setOwner(ME4)
    useCyberspace.getState().addTarget(T, 'friend')
    let r: SelfRecord = {}
    targetsPart.local(ME4, r)
    expect((r.tg as Record<string, { m?: { v: unknown }; x?: number }>)[T].m?.v).toEqual({ pubkey: T, name: 'friend' })
    useCyberspace.getState().removeTarget(T)
    r = {}
    targetsPart.local(ME4, r)
    expect((r.tg as Record<string, { m?: unknown; x?: number }>)[T].m).toBeUndefined()
    expect((r.tg as Record<string, { x?: number }>)[T].x).toBeDefined()
    useCyberspace.getState().addTarget(T, 'friend')
    r = {}
    targetsPart.local(ME4, r)
    expect((r.tg as Record<string, { m?: unknown }>)[T].m).toBeDefined()
    for (const l of personalListsMade()) await l.flush()
  })

  it('two tabs: a stale tab\'s write never takes away the other tab\'s removal (merged on write)', () => {
    const ME5 = '5'.repeat(64)
    writeLedger('two-tabs', ME5, { p: { m: { at: 10, v: 'p' } } })
    // Tab A takes p off; tab B (nothing held, as another page) then writes its old copy of p.
    noteRemoved('two-tabs', ME5, 'p', 20)
    forgetHeldLedgers()
    writeLedger('two-tabs', ME5, { p: { m: { at: 10, v: 'p' } }, q: { m: { at: 15, v: 'q' } } })
    forgetHeldLedgers()
    const stored = readLedgerRaw('two-tabs', ME5)
    expect(stored.p.m).toBeUndefined()
    expect(stored.p.x).toBe(20)
    expect(stored.q.m).toBeDefined()
  })
})
