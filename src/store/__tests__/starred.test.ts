/**
 * starred.test.ts: the Starred Places list (lib/starred.ts, useStarred.ts).
 *
 * A page load is a fresh copy of the store module over the same IndexedDB
 * and localStorage, signed in as an identity (starredList.setOwner), so
 * persistence is checked by loading the module again. The list is each
 * identity's own (owner ruling, 2026-11-19); the list builds before kept in
 * localStorage once per device goes to the identity signed in when it is
 * first read, and is left where it was.
 *
 * Since the places sync (owner, 2026-12-12: "wednesday: we should sync saved
 * chunks and coordinates"), the list is kept by store/starredChunks.ts in the
 * saved chunks' record, per identity, in the device's key-value store
 * (kvStore in the app, `kv` here, which a page load keeps as the database
 * does). A page load sets that engine's identity as starredChunksLive does,
 * and a switch moves both it and the old personal list, which is now only
 * read, to fold its places in once.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_STARRED, NICKNAME_MAX, STARRED_KEY, addPlace, placeName, removePlace, type StarSpot, type StarredPlace } from '../../lib/starred'

const mem = new Map<string, string>()
const working = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, String(v)) },
  removeItem: (k: string) => { mem.delete(k) },
  clear: () => { mem.clear() },
}
const broken = {
  getItem: () => { throw new Error('SecurityError: storage is disabled') },
  setItem: () => { throw new Error('QuotaExceededError') },
  removeItem: () => { throw new Error('SecurityError') },
  clear: () => { throw new Error('SecurityError') },
}
const g = globalThis as { localStorage?: unknown }

const ME = 'ee'.repeat(32)
const OTHER = 'dd'.repeat(32)

type Mod = typeof import('../useStarred')
let current: Mod | null = null
/** A page load signed in as `owner`: what the last one wrote is on disk first. */
let lists: typeof import('../personalLists') | null = null
let chunks: typeof import('../starredChunks') | null = null
/** The device's key-value store, where the synced record is kept per identity (kvStore in the app). */
const kvMem = new Map<string, string>()
const kv = { getItem: (k: string) => kvMem.get(k) ?? null, setItem: (k: string, v: string) => { kvMem.set(k, v) }, removeItem: (k: string) => { kvMem.delete(k) } }
/** What the engine stores in: the working store, one that throws (as `broken`), or none at all. */
let engineStorage: typeof kv | typeof broken | null = kv
/** The engine's read-change-write on the stored record (kvStore kvUpdate in the app); by default one over `engineStorage`. */
let engineUpdate: ((key: string, fn: (stored: string | null) => string | null) => Promise<string | null>) | undefined
/** Who is signed in, as the engine reads it (useCyberspace's identity in the app). */
let self = ME
async function load(owner = ME): Promise<Mod['useStarred']> {
  await current?.starredList.flush()
  await chunks?.starredWrites()
  // The page before is closed, as a reload closes it.
  lists?.stopHearingOtherTabs()
  vi.resetModules()
  self = owner
  chunks = await import('../starredChunks')
  chunks.setStarredDeps({ self: () => self, live: () => false, storage: engineStorage, prefs: null, ...(engineUpdate ? { update: engineUpdate } : {}) })
  current = await import('../useStarred')
  lists = await import('../personalLists')
  await current.starredList.setOwner(owner)
  return current.useStarred
}
/** Sign in as `owner` on this page: the engine's identity (starredChunksLive) and the old list's (personalStart) follow. */
function switchTo(owner: string): Promise<void> {
  self = owner
  chunks!.identityChanged()
  return current!.starredList.setOwner(owner)
}

const spot = (x: bigint, plane: 0 | 1 = 0, label = `${x}, 2, 3`): StarSpot => ({
  position: { x, y: 2n, z: 3n }, plane, label, input: `${x}, 2, 3`,
})

describe('Starred Places', () => {
  beforeEach(() => {
    lists?.stopHearingOtherTabs(); lists = null
    mem.clear(); g.localStorage = working; current = null
    kvMem.clear(); engineStorage = kv; engineUpdate = undefined; chunks = null; self = ME
    ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()
    vi.spyOn(console, 'warn').mockImplementation(() => { /* the tests check what happened */ })
  })
  afterEach(() => { g.localStorage = working; vi.restoreAllMocks() })

  it('adds a place at the top with when it was starred and the zoom', async () => {
    const S = await load()
    S.getState().add(spot(1n), 40)
    S.getState().add(spot(2n))
    const [top, next] = S.getState().places
    expect(top.input).toBe('2, 2, 3')
    expect(next).toMatchObject({ input: '1, 2, 3', plane: 0, label: '1, 2, 3', scaleExp: 40 })
    expect(typeof next.at).toBe('number')
  })

  it('keeps one entry per place: starring it again moves it to the top', async () => {
    const S = await load()
    S.getState().add(spot(1n))
    S.getState().add(spot(2n))
    S.getState().add(spot(1n, 0, 'RENAMED'))
    expect(S.getState().places.map((p) => p.input)).toEqual(['1, 2, 3', '2, 2, 3'])
    expect(S.getState().places[0].label).toBe('RENAMED')
  })

  it('treats the same axes in the other plane as a different place', async () => {
    const S = await load()
    S.getState().add(spot(1n, 0))
    S.getState().add(spot(1n, 1))
    expect(S.getState().places).toHaveLength(2)
  })

  it('removes by text and plane, leaving the rest', async () => {
    const S = await load()
    S.getState().add(spot(1n, 0))
    S.getState().add(spot(1n, 1))
    S.getState().remove({ input: '1, 2, 3', plane: 0 })
    expect(S.getState().places.map((p) => p.plane)).toEqual([1])
  })

  it('toggles: a starred place is removed, an unstarred one added', async () => {
    const S = await load()
    expect(S.getState().toggle(spot(5n))).toBe('added')
    expect(S.getState().places).toHaveLength(1)
    expect(S.getState().toggle(spot(5n))).toBe('removed')
    expect(S.getState().places).toHaveLength(0)
  })

  it('persists across a reload, under the identity signed in, and never writes the old device-wide key', async () => {
    const S = await load()
    S.getState().add(spot(7n), 33)
    const again = await load()
    expect(again.getState().places).toMatchObject([{ input: '7, 2, 3', plane: 0, scaleExp: 33 }])
    expect(mem.has(STARRED_KEY)).toBe(false)
    again.getState().remove({ input: '7, 2, 3', plane: 0 })
    expect((await load()).getState().places).toEqual([])
  })

  it('a new identity starts with none, and each finds its own again (the switch the owner asked for)', async () => {
    const S = await load(ME)
    S.getState().add(spot(1n))
    await switchTo(OTHER)
    expect(S.getState().places).toEqual([])
    S.getState().add(spot(2n))
    await switchTo(ME)
    expect(S.getState().places.map((p) => p.input)).toEqual(['1, 2, 3'])
    expect((await load(OTHER)).getState().places.map((p) => p.input)).toEqual(['2, 2, 3'])
  })

  it('a star made while a switch is still reading is kept for the identity it was made for, and loses nothing already stored for it', async () => {
    // OTHER's list as another tab stored it: in the database, not yet in this tab's copy in memory (kvStore's mirror
    // hears of another tab's write late). That is the read still under way when the star lands.
    vi.resetModules()
    const tab2 = await import('../starredChunks')
    tab2.setStarredDeps({ self: () => OTHER, live: () => false, storage: kv, prefs: null })
    tab2.starPlace({ input: '5, 2, 3', label: '5, 2, 3', plane: 0, at: 1 })
    await tab2.starredWrites()
    const mirror = new Map<string, string>()
    engineStorage = { getItem: (k: string) => mirror.get(k) ?? null, setItem: (k: string, v: string) => { mirror.set(k, v) }, removeItem: (k: string) => { mirror.delete(k) } }
    engineUpdate = async (key, fn) => {
      const next = fn(kvMem.get(key) ?? null)
      if (next === null) { kvMem.delete(key); mirror.delete(key) } else { kvMem.set(key, next); mirror.set(key, next) }
      return next
    }
    const S = await load(ME)
    S.getState().add(spot(1n))
    const switching = switchTo(OTHER)
    S.getState().add(spot(3n))
    // At once: the new star, on the new identity's list, and nothing of ME's.
    expect(S.getState().places.map((p) => p.input)).toEqual(['3, 2, 3'])
    await switching
    await chunks!.starredWrites()
    // Written into OTHER's stored list, not over it.
    expect(S.getState().places.map((p) => p.input)).toEqual(['3, 2, 3', '5, 2, 3'])
    engineStorage = kv
    engineUpdate = undefined
    expect((await load(ME)).getState().places.map((p) => p.input)).toEqual(['1, 2, 3'])
    expect((await load(OTHER)).getState().places.map((p) => p.input)).toEqual(['3, 2, 3', '5, 2, 3'])
  })

  it('the list kept once per device goes to the identity signed in when first read, once, and stays in localStorage', async () => {
    const old = JSON.stringify([{ input: '1, 2, 3', label: 'home', plane: 0, at: 1 }])
    mem.set(STARRED_KEY, old)
    expect((await load(ME)).getState().places.map((p) => p.label)).toEqual(['home'])
    expect((await load(OTHER)).getState().places).toEqual([])
    expect((await load(ME)).getState().places.map((p) => p.label)).toEqual(['home'])
    expect(mem.get(STARRED_KEY)).toBe(old)
  })

  it('a move interrupted before the database took it is made again on the next load, from the untouched original', async () => {
    mem.set(STARRED_KEY, JSON.stringify([{ input: '1, 2, 3', label: 'home', plane: 0, at: 1 }]))
    const db = await import('../../lib/personalDb')
    vi.resetModules()
    vi.doMock('../../lib/personalDb', async () => ({ ...db, adopt: () => Promise.reject(new Error('AbortError: the page closed')) }))
    const failed = await import('../useStarred')
    await failed.starredList.setOwner(ME)
    vi.doUnmock('../../lib/personalDb')
    current = null
    expect((await load(ME)).getState().places.map((p) => p.label)).toEqual(['home'])
  })

  it('drops malformed rows and unreadable JSON instead of failing', async () => {
    mem.set(STARRED_KEY, JSON.stringify([{ input: '1, 2, 3', label: 'ok', plane: 0, at: 1 }, { input: 5 }, null, { input: 'x', label: 'y', plane: 3, at: 1 }]))
    expect((await load()).getState().places.map((p) => p.label)).toEqual(['ok'])
    // A fresh database: the personal lists and the record kept beside them both start empty.
    ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()
    kvMem.clear()
    current = null
    mem.set(STARRED_KEY, '{not json')
    expect((await load()).getState().places).toEqual([])
  })

  it('works for the visit when storage cannot be read or written', async () => {
    g.localStorage = broken
    engineStorage = broken
    const S = await load()
    expect(S.getState().places).toEqual([])
    expect(() => S.getState().add(spot(9n))).not.toThrow()
    expect(S.getState().places).toHaveLength(1)
    expect(() => S.getState().remove({ input: '9, 2, 3', plane: 0 })).not.toThrow()
    expect(S.getState().places).toHaveLength(0)
  })

  it('works when there is no storage at all', async () => {
    g.localStorage = undefined
    engineStorage = null
    const S = await load()
    expect(() => S.getState().add(spot(9n))).not.toThrow()
    expect(S.getState().places).toHaveLength(1)
  })

  it('renames a place: trimmed, spaces folded, capped, persisted; empty takes the nickname away', async () => {
    const S = await load()
    S.getState().add(spot(4n))
    S.getState().rename({ input: '4, 2, 3', plane: 0 }, '   the   old\n mill  ')
    expect(S.getState().places[0].nickname).toBe('the old mill')
    expect(placeName(S.getState().places[0])).toBe('the old mill')
    expect((await load()).getState().places[0].nickname).toBe('the old mill')
    const S2 = await load()
    S2.getState().rename({ input: '4, 2, 3', plane: 0 }, 'x'.repeat(NICKNAME_MAX + 20))
    expect(S2.getState().places[0].nickname).toHaveLength(NICKNAME_MAX)
    S2.getState().rename({ input: '4, 2, 3', plane: 0 }, '   ')
    expect(S2.getState().places[0].nickname).toBeUndefined()
    expect(placeName(S2.getState().places[0])).toBe('4, 2, 3')
  })

  it('drops a stored nickname that is not text', async () => {
    mem.set(STARRED_KEY, JSON.stringify([{ input: '1, 2, 3', label: 'a', plane: 0, at: 1, nickname: 5 }, { input: '2, 2, 3', label: 'b', plane: 0, at: 1, nickname: 'home' }]))
    expect((await load()).getState().places.map((p) => p.nickname)).toEqual(['home'])
  })

  it('REMOVE with UNDO keeps the place whole for UNDO_MS: UNDO brings it back as it was, in its place by date', async () => {
    const S = await load()
    const { UNDO_MS } = await import('../starredChunks')
    S.getState().add(spot(6n), 9)
    S.getState().add(spot(7n))
    S.getState().rename({ input: '6, 2, 3', plane: 0 }, 'Rooftop')
    const was = S.getState().places.find((p) => p.input === '6, 2, 3')!
    expect(S.getState().removeUndoable({ input: '6, 2, 3', plane: 0 }, 1000)).toBe(true)
    expect(S.getState().places.map((p) => p.input)).toEqual(['7, 2, 3'])
    expect(S.getState().removed).toEqual({ place: was, until: 1000 + UNDO_MS })
    expect(S.getState().undoRemove()).toBe(true)
    expect(S.getState().places.find((p) => p.input === '6, 2, 3')).toEqual(was)
    expect(S.getState().removed).toBeNull()
    // Its time up: the removal holds, and a second UNDO does nothing.
    S.getState().removeUndoable({ input: '6, 2, 3', plane: 0 }, 1000)
    S.getState().expireUndo(1000 + UNDO_MS - 1)
    expect(S.getState().removed).not.toBeNull()
    S.getState().expireUndo(1000 + UNDO_MS)
    expect(S.getState().removed).toBeNull()
    expect(S.getState().undoRemove()).toBe(false)
    expect(S.getState().places.map((p) => p.input)).toEqual(['7, 2, 3'])
    // Nothing there to remove: nothing offered.
    expect(S.getState().removeUndoable({ input: '9, 9, 9', plane: 0 })).toBe(false)
  })

  it('UNDO lasts across a re-read of the same identity\'s list (another tab saving), and goes with a switch', async () => {
    const S = await load()
    S.getState().add(spot(6n))
    S.getState().add(spot(7n))
    S.getState().removeUndoable({ input: '6, 2, 3', plane: 0 })
    await chunks!.starredWrites()
    // Another tab of this device stars a place: this tab's list is read again (kvStore's `storage` event) and shows it.
    vi.resetModules()
    const tab2 = await import('../starredChunks')
    tab2.setStarredDeps({ self: () => ME, live: () => false, storage: kv, prefs: null })
    tab2.starPlace({ input: '8, 2, 3', label: '8, 2, 3', plane: 0, at: Date.now() })
    await tab2.starredWrites()
    chunks!.heardElsewhere(null)
    expect(S.getState().places.map((p) => p.input)).toContain('8, 2, 3')
    expect(S.getState().removed?.place.input).toBe('6, 2, 3')
    expect(S.getState().undoRemove()).toBe(true)
    S.getState().removeUndoable({ input: '6, 2, 3', plane: 0 })
    await switchTo(OTHER)
    expect(S.getState().removed).toBeNull()
  })

  it('closes the card of a place that is removed', async () => {
    const S = await load()
    S.getState().add(spot(3n))
    S.getState().select({ input: '3, 2, 3', plane: 0 })
    S.getState().remove({ input: '3, 2, 3', plane: 0 })
    expect(S.getState().selected).toBeNull()
  })

  it('the places an identity kept on this device before are folded into its synced record once, and the old list is left as it was', async () => {
    const kept = [{ input: '1, 2, 3', label: 'home', plane: 0, at: 1_795_000_000_000, nickname: 'Home' }, { input: '4, 5, 6', label: 'mill', plane: 1, at: 1_795_100_000_000 }]
    const db = await import('../../lib/personalDb')
    const d = await db.openPersonalDb()
    await db.writeList(d, ME, 'starred-places', kept)
    const S = await load(ME)
    expect(S.getState().places).toEqual([kept[1], kept[0]])
    // In the record, waiting for the next write (LOCAL here), at the time each was starred.
    expect(chunks!.isDirty(ME)).toBe(true)
    expect(chunks!.localFor(ME).rec.p!['0:1, 2, 3']).toMatchObject({ n: 'Home', t: 1_795_000_000 })
    expect(chunks!.localFor(ME).pm).toEqual({ '0:1, 2, 3': kept[0].at, '1:4, 5, 6': kept[1].at })
    // Another identity on this device has none of them.
    expect((await load(OTHER)).getState().places).toEqual([])
    // Removed after the move: it does not come back on the next load, though the old list still holds it.
    const again = await load(ME)
    again.getState().remove({ input: '1, 2, 3', plane: 0 })
    expect((await load(ME)).getState().places.map((p) => p.input)).toEqual(['4, 5, 6'])
    await current!.starredList.flush()
    const d2 = await db.openPersonalDb()
    expect(await db.readList(d2, ME, 'starred-places')).toEqual(kept)
  })

  it('a place a build from before stars in the old list after the move is folded in on the next load; one moved and removed since stays removed', async () => {
    const db = await import('../../lib/personalDb')
    const home = { input: '1, 2, 3', label: 'home', plane: 0, at: 1_795_000_000_000 }
    await db.writeList(await db.openPersonalDb(), ME, 'starred-places', [home])
    const S = await load(ME)
    expect(S.getState().places.map((p) => p.input)).toEqual(['1, 2, 3'])
    S.getState().remove({ input: '1, 2, 3', plane: 0 })
    await chunks!.starredWrites()
    // A tab of the build from before, left open through the deploy, stars a place: it writes only the old list.
    const cafe = { input: '7, 8, 9', label: 'cafe', plane: 1, at: 1_795_200_000_000 }
    await db.writeList(await db.openPersonalDb(), ME, 'starred-places', [cafe, home])
    const again = await load(ME)
    expect(again.getState().places.map((p) => p.input)).toEqual(['7, 8, 9'])
    expect(chunks!.isDirty(ME)).toBe(true)
    // Read again with nothing new in it: nothing folded, nothing back.
    expect((await load(ME)).getState().places.map((p) => p.input)).toEqual(['7, 8, 9'])
  })

  it('a star made before the engine knows the identity (the app still starting) is folded into that identity\'s record when it arrives, never dropped for the record\'s list', async () => {
    // The owner's test of #1292 (2026-12-16: "starring doesn't sync"): the identity was restored, the sync not yet told.
    const S = await load('')
    S.getState().add(spot(1n), 12)
    S.getState().add(spot(2n))
    S.getState().rename({ input: '1, 2, 3', plane: 0 }, 'Mill')
    const before = S.getState().places
    expect(before.map((p) => p.input)).toEqual(['2, 2, 3', '1, 2, 3'])
    // The identity reaches the sync (starredChunksLive: its deps, then identityChanged).
    self = ME
    chunks!.identityChanged()
    expect(S.getState().places).toEqual(before)
    // In the record, so it is written with the next sync, and kept across a reload.
    expect(Object.keys(chunks!.localFor(ME).rec.p ?? {}).sort()).toEqual(['0:1, 2, 3', '0:2, 2, 3'])
    expect(chunks!.isDirty(ME)).toBe(true)
    // A read of the relay (nothing there yet) takes none of it away.
    await chunks!.syncStarred(false)
    expect(S.getState().places).toEqual(before)
    expect((await load(ME)).getState().places).toEqual(before)
  })

  it('keeps at most MAX_STARRED, dropping the oldest', () => {
    let list: StarredPlace[] = []
    for (let i = 0; i < MAX_STARRED + 5; i++) list = addPlace(list, { input: `${i}, 0, 0`, label: `${i}`, plane: 0, at: i })
    expect(list).toHaveLength(MAX_STARRED)
    expect(list[0].input).toBe(`${MAX_STARRED + 4}, 0, 0`)
    expect(removePlace(list, { input: '4, 0, 0', plane: 0 })).toHaveLength(MAX_STARRED)
  })
})
