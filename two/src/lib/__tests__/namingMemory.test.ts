/**
 * namingMemory.test.ts - the builder key namings a viewer found, kept in
 * IndexedDB between visits (lib/terrain/namingMemory.ts, bug #67): per npub,
 * read back by a later visit, let go of, and not used past the 30 days a
 * key's verdict is kept. Throwaway keys only; no network.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { NAMING_MAX_AGE_MS, namingMemory } from '../terrain/namingMemory'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const K = 'c'.repeat(64)
const ID = 'd'.repeat(64)
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 30))

beforeEach(() => {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
})

describe('namings remembered between visits', () => {
  it('one kept by a viewer is read back by the next visit, and by that viewer only', async () => {
    let viewer = A
    const first = namingMemory({ viewer: () => viewer })
    first.put('e'.repeat(64), K, { id: ID, at: 1_795_588_663 })
    await settle()
    first.forgetAll()
    const later = namingMemory({ viewer: () => viewer })
    expect(await later.get('e'.repeat(64), [K])).toEqual(new Map([[K, { id: ID, at: 1_795_588_663 }]]))
    // Another npub on the same device keeps its own, and never sees or deletes the first's.
    viewer = B
    expect((await later.get('e'.repeat(64), [K])).size).toBe(0)
    later.forget('e'.repeat(64), K)
    await settle()
    viewer = A
    later.forgetAll()
    expect((await namingMemory({ viewer: () => viewer }).get('e'.repeat(64), [K])).size).toBe(1)
  })

  it('let go of, it is gone for the next visit too; past 30 days unconfirmed, it is not used', async () => {
    let now = 1_000_000
    const mem = namingMemory({ viewer: () => A, now: () => now })
    mem.put('e'.repeat(64), K, { id: ID, at: 1 })
    expect((await mem.get('e'.repeat(64), [K])).size).toBe(1)
    now += NAMING_MAX_AGE_MS
    expect((await mem.get('e'.repeat(64), [K])).size).toBe(0)
    mem.forget('e'.repeat(64), K)
    await settle()
    mem.forgetAll()
    now = 1_000_000
    expect((await namingMemory({ viewer: () => A, now: () => now }).get('e'.repeat(64), [K])).size).toBe(0)
  })

  it('without IndexedDB it keeps them for the visit, and never throws', async () => {
    const mem = namingMemory({ viewer: () => A, open: () => Promise.reject(new Error('no IndexedDB')) })
    mem.put('e'.repeat(64), K, { id: ID, at: 1 })
    expect((await mem.get('e'.repeat(64), [K])).get(K)).toEqual({ id: ID, at: 1 })
    expect((await namingMemory({ viewer: () => undefined }).get('e'.repeat(64), [K])).size).toBe(0)
  })
})
