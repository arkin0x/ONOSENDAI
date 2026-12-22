/**
 * spriteKeep.test.ts - the CODEX's sprites through a device whose database is slow or fails (review of #1380,
 * 2026-12-22): what was found before travellers, in a session without the database, or in a tab of the old build is
 * never lost (store/spriteWatch.ts THE RECORD BEFORE, OUT OF REACH). The real lib/kvStore.ts on a made-up IndexedDB.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
const local = vi.hoisted(() => {
  const mem = new Map<string, string>()
  const s = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: s, configurable: true, writable: true })
  return s
})

vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), publish: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []) }))

import { hydrateKv, kvFlush, kvGet, kvSet, resetKvForTests } from '../../lib/kvStore'
import { newMark, readSprites, writeSprites } from '../../lib/sprites/watch'
import { spriteVectors as V, MOVERS } from '../../lib/sprites/__tests__/spritesFixture'
import { useCyberspace } from '../useCyberspace'
import { ASIDE_PREFIX, OLD_SPRITES_PREFIX, SPRITES_PREFIX, loadSprites, noteSpritesSeen, resetSpriteWatchForTest, unwatchSprite, useSpriteWatch, watchSprite } from '../spriteWatch'

const ME = useCyberspace.getInitialState().identity.pubkey
const NEW = SPRITES_PREFIX + ME, OLD = OLD_SPRITES_PREFIX + ME
const id = (i: number): string => MOVERS[i].id
const gone = V.gone[1].id as string
const T0 = 1_766_000_000_000
/** What was found before travellers. */
const before = writeSprites({ watched: { [gone]: { at: T0, block: 970520, from: [1, 2, 3], upTo: 970530, sum: 65536 * 700 }, [id(0)]: newMark(T0, null) }, seen: { [gone]: 7, [id(0)]: 8 } })
const seen = (): string[] => Object.keys(useSpriteWatch.getState().record.seen).sort()
const watched = (): string[] => Object.keys(useSpriteWatch.getState().record.watched).sort()

/** The page closes: what it had written lands, and nothing in memory is left. */
async function close(): Promise<void> {
  await kvFlush()
  resetSpriteWatchForTest()
  resetKvForTests()
}
async function open(): Promise<void> {
  expect(await hydrateKv()).toBe('idb')
  loadSprites()
}
/** A load on which the database never opens, or refuses to. */
async function openWithout(how: 'slow' | 'failed'): Promise<void> {
  const real = indexedDB.open
  const spy = vi.spyOn(indexedDB, 'open').mockImplementation(function (this: IDBFactory, ...a: Parameters<IDBFactory['open']>) {
    if (how === 'failed') throw new Error('no database')
    void real
    void a
    return {} as IDBOpenDBRequest
  })
  expect(await hydrateKv(20)).toBe('blind')
  spy.mockRestore()
  loadSprites()
}

beforeEach(async () => {
  resetSpriteWatchForTest()
  resetKvForTests()
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  local.clear()
  // The old build's record, in the database as it is on every device since records moved there.
  local.setItem(OLD, before)
  await hydrateKv()
  expect(local.getItem(OLD)).toBeNull()
  await close()
})
afterEach(() => { resetSpriteWatchForTest(); resetKvForTests(); vi.restoreAllMocks() })

for (const how of ['slow', 'failed'] as const) {
  describe(`the database is ${how} on the first load after the update`, () => {
    it('a sprite found in that session starts a record of its own, and the next load has it and every old find', async () => {
      await openWithout(how)
      expect(seen()).toEqual([])
      noteSpritesSeen([id(4)], 900)
      watchSprite(id(5), null, T0 + 5)
      await close()
      await open()
      expect(seen()).toEqual([gone, id(0), id(4), id(5)].sort())
      expect(watched()).toEqual([gone, id(0), id(5)].sort())
      expect(useSpriteWatch.getState().record.watched[gone]).toMatchObject({ upTo: 970530, sum: 65536 * 700 })
      // And it is kept so: the load after reads one record, and the old one is as it was.
      await close()
      await open()
      expect(seen()).toEqual([gone, id(0), id(4), id(5)].sort())
      expect(kvGet(OLD)).toBe(before)
    })
  })
}

describe('a later load without the database', () => {
  it('what is found then is set aside by the next load, and taken back into the record', async () => {
    await open()
    noteSpritesSeen([id(1)], 100)
    await close()
    await openWithout('slow')
    noteSpritesSeen([id(4)], 900)
    watchSprite(id(5), null, T0 + 5)
    expect(local.getItem(ASIDE_PREFIX + ME)).toBe('1')
    await close()
    await open()
    await vi.waitFor(() => expect(local.getItem(ASIDE_PREFIX + ME)).toBeNull())
    expect(seen()).toEqual([gone, id(0), id(1), id(4), id(5)].sort())
    expect(watched()).toEqual([gone, id(0), id(5)].sort())
    await close()
    await open()
    expect(seen()).toEqual([gone, id(0), id(1), id(4), id(5)].sort())
  })
})

describe('a tab of the old build left open', () => {
  it('what it finds after the record moved is merged in, and what the player took off here stays off', async () => {
    await open()
    unwatchSprite(id(0))
    noteSpritesSeen([id(1)], 100)
    const was = readSprites(before)
    kvSet(OLD, writeSprites({ watched: { ...was.watched, [id(3)]: newMark(T0 + 50, null) }, seen: { ...was.seen, [id(2)]: 950 } }))
    loadSprites()
    expect(seen()).toEqual([gone, id(0), id(1), id(2)].sort())
    expect(watched()).toEqual([gone, id(3)].sort())
    await close()
    await open()
    expect(seen()).toEqual([gone, id(0), id(1), id(2)].sort())
    expect(readSprites(kvGet(NEW)).seen[id(2)]).toBe(950)
  })
})
