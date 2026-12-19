/**
 * starred.test.ts: the Starred Places list (lib/starred.ts, useStarred.ts).
 *
 * A page load is a fresh copy of the store module over the same IndexedDB
 * and localStorage, signed in as an identity (starredList.setOwner), so
 * persistence is checked by loading the module again. The list is each
 * identity's own (owner ruling, 2026-11-19); the list builds before kept in
 * localStorage once per device goes to the identity signed in when it is
 * first read, and is left where it was.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_STARRED, NICKNAME_MAX, STARRED_KEY, addPlace, cleanPlaces, isGlyphRef, placeName, removePlace, withGlyph, type StarSpot, type StarredPlace } from '../../lib/starred'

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
async function load(owner = ME): Promise<Mod['useStarred']> {
  await current?.starredList.flush()
  // The page before is closed, as a reload closes it.
  lists?.stopHearingOtherTabs()
  vi.resetModules()
  current = await import('../useStarred')
  lists = await import('../personalLists')
  await current.starredList.setOwner(owner)
  return current.useStarred
}

const spot = (x: bigint, plane: 0 | 1 = 0, label = `${x}, 2, 3`): StarSpot => ({
  position: { x, y: 2n, z: 3n }, plane, label, input: `${x}, 2, 3`,
})

describe('Starred Places', () => {
  beforeEach(() => {
    lists?.stopHearingOtherTabs(); lists = null
    mem.clear(); g.localStorage = working; current = null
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
    await current!.starredList.setOwner(OTHER)
    expect(S.getState().places).toEqual([])
    S.getState().add(spot(2n))
    await current!.starredList.setOwner(ME)
    expect(S.getState().places.map((p) => p.input)).toEqual(['1, 2, 3'])
    expect((await load(OTHER)).getState().places.map((p) => p.input)).toEqual(['2, 2, 3'])
  })

  it('a star made while a switch is still reading is kept for the identity it was made for', async () => {
    const S = await load(ME)
    S.getState().add(spot(1n))
    const switching = current!.starredList.setOwner(OTHER)
    S.getState().add(spot(3n))
    await switching
    expect(S.getState().places.map((p) => p.input)).toEqual(['3, 2, 3'])
    expect((await load(ME)).getState().places.map((p) => p.input)).toEqual(['1, 2, 3'])
    expect((await load(OTHER)).getState().places.map((p) => p.input)).toEqual(['3, 2, 3'])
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
    ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()
    current = null
    mem.set(STARRED_KEY, '{not json')
    expect((await load()).getState().places).toEqual([])
  })

  it('works for the visit when storage cannot be read or written', async () => {
    g.localStorage = broken
    const S = await load()
    expect(S.getState().places).toEqual([])
    expect(() => S.getState().add(spot(9n))).not.toThrow()
    expect(S.getState().places).toHaveLength(1)
    expect(() => S.getState().remove({ input: '9, 2, 3', plane: 0 })).not.toThrow()
    expect(S.getState().places).toHaveLength(0)
  })

  it('works when there is no storage at all', async () => {
    g.localStorage = undefined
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
    await current!.starredList.flush()
    await current!.starredList.reread()
    expect(S.getState().removed?.place.input).toBe('6, 2, 3')
    expect(S.getState().undoRemove()).toBe(true)
    S.getState().removeUndoable({ input: '6, 2, 3', plane: 0 })
    await current!.starredList.setOwner(OTHER)
    expect(S.getState().removed).toBeNull()
  })

  it('closes the card of a place that is removed', async () => {
    const S = await load()
    S.getState().add(spot(3n))
    S.getState().select({ input: '3, 2, 3', plane: 0 })
    S.getState().remove({ input: '3, 2, 3', plane: 0 })
    expect(S.getState().selected).toBeNull()
  })

  it('keeps at most MAX_STARRED, dropping the oldest', () => {
    let list: StarredPlace[] = []
    for (let i = 0; i < MAX_STARRED + 5; i++) list = addPlace(list, { input: `${i}, 0, 0`, label: `${i}`, plane: 0, at: i })
    expect(list).toHaveLength(MAX_STARRED)
    expect(list[0].input).toBe(`${MAX_STARRED + 4}, 0, 0`)
    expect(removePlace(list, { input: '4, 0, 0', plane: 0 })).toHaveLength(MAX_STARRED)
  })

  // A place's cairn (owner, 2026-12-19: "This glyph should be saved under this saved place (the cairn reference) so
  // that it syncs ... and can be recalled later if desired").
  const CAIRN = '50e4e5e0ec93' + 'ab'.repeat(26)

  it('a place kept before places had a cairn reads as it always did, with none', () => {
    const old = [{ input: '1, 2, 3', label: 'Old one', plane: 0, at: 5, scaleExp: 7, nickname: 'Home' }, { input: '4, 5, 6', label: '4, 5, 6', plane: 1, at: 4 }]
    const list = cleanPlaces(old)
    expect(list).toEqual(old)
    expect(list.every((p) => !('glyph' in p))).toBe(true)
  })

  it('the cairn is its event id, 64 lowercase hex; anything else is dropped alone, never the place with it', () => {
    expect(isGlyphRef(CAIRN)).toBe(true)
    for (const bad of [CAIRN.slice(0, 12), CAIRN.toUpperCase(), `${CAIRN}0`, 12, null, '', 'g'.repeat(64)]) expect(isGlyphRef(bad)).toBe(false)
    const place = { input: '1, 2, 3', label: 'L', plane: 0, at: 5 }
    expect(cleanPlaces([{ ...place, glyph: CAIRN }])).toEqual([{ ...place, glyph: CAIRN }])
    expect(cleanPlaces([{ ...place, glyph: 'not an id' }, { ...place, input: '9, 9, 9', glyph: 7 }])).toEqual([place, { ...place, input: '9, 9, 9' }])
    expect(withGlyph({ ...place, plane: 0, glyph: CAIRN }, null)).toEqual(place)
    expect(withGlyph({ ...place, plane: 0 }, CAIRN).glyph).toBe(CAIRN)
  })

  it('a place keeps its cairn across a reload, a rename, an UNDO and being starred again; another place has none', async () => {
    const S = await load()
    S.getState().add(spot(1n), 40)
    S.getState().add(spot(2n))
    S.getState().setGlyph({ input: '1, 2, 3', plane: 0 }, CAIRN)
    expect(S.getState().places.map((p) => p.glyph)).toEqual([undefined, CAIRN])
    S.getState().rename({ input: '1, 2, 3', plane: 0 }, 'Ledge')
    const again = await load()
    expect(again.getState().places.find((p) => p.input === '1, 2, 3')).toMatchObject({ nickname: 'Ledge', scaleExp: 40, glyph: CAIRN })
    again.getState().removeUndoable({ input: '1, 2, 3', plane: 0 })
    expect(again.getState().undoRemove()).toBe(true)
    expect(again.getState().places.find((p) => p.input === '1, 2, 3')?.glyph).toBe(CAIRN)
    // Starred again (the star pressed on the same spot): the same place, the same cairn.
    again.getState().add(spot(1n))
    expect(again.getState().places[0]).toMatchObject({ input: '1, 2, 3', glyph: CAIRN })
    // Not an event id: the place keeps what it had. Null takes it away.
    again.getState().setGlyph({ input: '1, 2, 3', plane: 0 }, null)
    expect('glyph' in again.getState().places[0]).toBe(false)
    again.getState().setGlyph({ input: 'nowhere', plane: 0 }, CAIRN)
    expect(again.getState().places.some((p) => p.input === 'nowhere')).toBe(false)
  })
})